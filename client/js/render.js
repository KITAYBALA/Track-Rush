'use strict';
/* Track Rush — renderer: WebGL setup, shaders, sun shadows, sky, particles, skid marks. */

const canvas = document.getElementById('c');
const gl = canvas.getContext('webgl', { antialias: true, alpha: false });
if (!gl) {
  const m = document.getElementById('msg'); m.style.display = 'flex';
  m.textContent = 'Sorry, this browser does not support WebGL, which the game needs.';
  throw new Error('no webgl');
}
const EXT_DEPTH = gl.getExtension('WEBGL_depth_texture');
const EXT_ANISO = gl.getExtension('EXT_texture_filter_anisotropic');

// ---------------------------------------------------------------------
// Shaders
// ---------------------------------------------------------------------
const PREC = '#ifdef GL_FRAGMENT_PRECISION_HIGH\nprecision highp float;\n#else\nprecision mediump float;\n#endif\n';
const LIT_VS = `
attribute vec3 aPos; attribute vec3 aNor; attribute vec3 aCol; attribute float aSurface;
uniform mat4 uProj, uView, uModel, uShadowMat;
varying vec3 vNor; varying vec3 vCol; varying vec3 vW; varying vec4 vSh; varying float vSurface;
void main() {
  vec4 w = uModel * vec4(aPos, 1.0);
  vW = w.xyz; vNor = (uModel * vec4(aNor, 0.0)).xyz; vCol = aCol; vSh = uShadowMat * w; vSurface = aSurface;
  gl_Position = uProj * uView * w;
}`;
const LIT_FS = PREC + `
varying vec3 vNor; varying vec3 vCol; varying vec3 vW; varying vec4 vSh; varying float vSurface;
uniform vec3 uSun, uSunCol, uSkyAmb, uGndAmb, uCam, uFog, uTint, uSkyRefl;
uniform float uAlpha, uMat, uShadowOn; uniform vec2 uFogRange, uShadowTexel;
// A low-precision sampler discards depth bits even in a highp expression.
#ifdef GL_FRAGMENT_PRECISION_HIGH
uniform highp sampler2D uShadow;
#else
uniform mediump sampler2D uShadow;
#endif
uniform sampler2D uNoise; uniform vec3 uSunGlow, uGrade; uniform float uDetail, uSoft;
uniform vec4 uHead; uniform vec3 uHeadDir; uniform vec4 uLamps[NL]; uniform float uWet;
vec3 grade(vec3 c) {            // colour grading: a bit more colour and contrast
  float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
  c = clamp(mix(vec3(l), c, uGrade.y) * uGrade.z, 0.0, 1.0);
  return mix(c, c * c * (3.0 - 2.0 * c), uGrade.x);
}
float shadowAt(vec4 sh, vec3 n, float ndl) {
  vec3 p = sh.xyz / sh.w;
  if (p.x < 0.0 || p.x > 1.0 || p.y < 0.0 || p.y > 1.0 || p.z > 1.0) return 1.0;
  // Compare each tap at its texel centre, on the receiving plane. Using
  // the centre fragment's depth for every tap stripes flat roads at low sun.
  vec3 lightX = normalize(cross(vec3(0.0, 1.0, 0.0), uSun));
  vec3 lightY = cross(uSun, lightX);
  vec2 depthPerUV = vec2(dot(n, lightX), dot(n, lightY)) * (210.0 / 799.0) / max(ndl, 0.035);
  vec2 pixel = p.xy / uShadowTexel - 0.5;
  vec2 fraction = fract(pixel);
  float receiver = p.z - 0.00024;
#ifndef GL_FRAGMENT_PRECISION_HIGH
  receiver -= 0.0012;
#endif
  float s = 0.0, cnt = 0.0;
  if (uSoft > 0.5) {               // High: 16 samples, softer edges
    for (int i = 0; i < 4; i++) for (int j = 0; j < 4; j++) {
      vec2 offset = vec2(float(i), float(j)) - 1.0 - fraction;
      vec2 weight = 2.0 - abs(offset);
      vec2 delta = offset * uShadowTexel;
      float d = texture2D(uShadow, p.xy + delta).r;
      s += receiver + dot(depthPerUV, delta) > d ? 0.0 : weight.x * weight.y;
    }
    cnt = 16.0;
  } else {
    vec2 centered = fraction - floor(fraction + 0.5);
    for (int i = -1; i <= 1; i++) for (int j = -1; j <= 1; j++) {
      vec2 offset = vec2(float(i), float(j)) - centered;
      vec2 weight = 1.5 - abs(offset);
      vec2 delta = offset * uShadowTexel;
      float d = texture2D(uShadow, p.xy + delta).r;
      s += receiver + dot(depthPerUV, delta) > d ? 0.0 : weight.x * weight.y;
      cnt += weight.x * weight.y;
    }
  }
  vec2 e = min(p.xy, 1.0 - p.xy);
  return mix(1.0, s / cnt, smoothstep(0.0, 0.08, min(e.x, e.y)));
}
void main() {
  if (uMat > 5.5) {                           // smoke and dust: soft round puffs, lit by the caller (uTint)
    float a = vCol.r; a = a * a * (3.0 - 2.0 * a);
    gl_FragColor = vec4(grade(mix(uTint, uFog, smoothstep(uFogRange.x, uFogRange.y, distance(vW, uCam)))), uAlpha * a); return;
  }
  if (uMat > 4.5) {                           // lit windows and neon: no lighting, but they fade into the fog
    gl_FragColor = vec4(grade(mix(vCol * uTint, uFog, smoothstep(uFogRange.x, uFogRange.y * 1.4, distance(vW, uCam)))), 1.0); return;
  }
  if (uMat > 3.5) { gl_FragColor = vec4(vCol * uTint, uAlpha); return; }           // glows and speed lines (added on top)
  if (uMat > 2.5) { gl_FragColor = vec4(grade(vCol * uTint), uAlpha); return; }
  vec3 n = normalize(vNor); if (!gl_FrontFacing) n = -n;
  float ndl = max(dot(n, uSun), 0.0);
  float sh = (uShadowOn > 0.5 && ndl > 0.0) ? shadowAt(vSh, n, ndl) : 1.0;
  vec3 amb = mix(uGndAmb, uSkyAmb, n.y * 0.5 + 0.5);
  vec3 base = vCol * uTint;
  float dist = distance(vW, uCam);
  bool asphalt = vSurface > 0.5 && vSurface < 1.5;
  bool frozen = vSurface > 1.5 && vSurface < 2.5;
#ifdef DETAIL
  if (asphalt) {
    vec2 p = abs(n.y) > 0.5 ? vW.xz : vec2(vW.x + vW.z, vW.y);
    float aggregate = texture2D(uNoise, p * 0.85).r - 0.5;
    base *= 1.0 + aggregate * 0.085 * uDetail * (1.0 - smoothstep(15.0, 75.0, dist));
  } else if (!frozen && uMat < 0.5) {
    // grass, sand, rock and walls: soft patches plus long brush strokes, like paint put on by hand
    vec2 pw = abs(n.y) > 0.5 ? vW.xz : vec2(vW.x + vW.z, vW.y);
    float patches = texture2D(uNoise, pw * 0.012 + 0.37).r - 0.5;
    float strokes = texture2D(uNoise, vec2(pw.x * 0.03, pw.y * 0.4) + 0.21).r - 0.5;
    base *= 1.0 + (patches * 0.20 + strokes * 0.10) * uDetail * (1.0 - smoothstep(40.0, 220.0, dist));
  }
#endif
  vec3 V = normalize(uCam - vW), Rv = reflect(-V, n);
  float wet = asphalt ? uWet : 0.0;
  vec3 light = amb + uSunCol * ndl * 0.9 * sh, spec = vec3(0.0);
  if (uHead.w > 0.0) {                        // the car's headlights
    vec3 L = uHead.xyz - vW; float d = length(L); L /= d;
    float a = uHead.w * smoothstep(0.80, 0.94, dot(-L, uHeadDir)) / (1.0 + d * d * 0.003) * (1.0 - smoothstep(55.0, 90.0, d));
    light += vec3(1.0, 0.93, 0.8) * a * max(dot(n, L), 0.0) * 2.6;
    spec += vec3(1.0, 0.93, 0.8) * a * pow(max(dot(Rv, L), 0.0), 60.0) * wet * 1.1;
  }
  for (int i = 0; i < NL; i++) {              // street lamps near the car
    vec4 lp = uLamps[i]; if (lp.w <= 0.0) continue;
    vec3 L = lp.xyz - vW; float d2 = dot(L, L); L *= inversesqrt(d2);
    float a = lp.w * 115.0 / (d2 + 22.0) * (1.0 - smoothstep(380.0, 1000.0, d2));
    light += vec3(1.0, 0.72, 0.42) * a * max(dot(n, L), 0.0);
    spec += vec3(1.0, 0.75, 0.45) * min(a, 1.2) * pow(max(dot(Rv, L), 0.0), 70.0) * wet * 1.3;
  }
  vec3 col = base * light;
  float alpha = uAlpha;
  if (uMat > 0.5 && uMat < 1.5) {
    vec3 H = normalize(uSun + V);
    float nh = max(dot(n, H), 0.0);
    float fresnel = pow(1.0 - max(dot(n, V), 0.0), 4.0);
    vec3 env = mix(uGndAmb * 0.62, uSkyRefl, smoothstep(-0.04, 0.10, Rv.y)) + uSkyRefl * 0.22 * exp(-abs(Rv.y) * 18.0);
    if (vSurface > 2.5 && vSurface < 3.5) {
      col = mix(col, env, 0.19 + 0.40 * fresnel) + uSunCol * pow(nh, 110.0) * 0.35 * sh;
    } else if (vSurface < 3.5) {
      col = mix(col, env, 0.07 + 0.30 * fresnel) + uSunCol * (0.50 * pow(nh, 90.0) + 0.08 * pow(nh, 14.0)) * sh;
    }
  } else if (frozen) {
    float fr = pow(1.0 - max(dot(n, V), 0.0), 3.0);
    col = mix(col, uSkyRefl, 0.10 + 0.31 * fr) + uSunCol * 0.25 * pow(max(dot(n, normalize(uSun + V)), 0.0), 64.0) * sh;
  } else if (uMat > 1.5) {                    // open water
    float fr = 0.3 + 0.7 * pow(1.0 - max(dot(n, V), 0.0), 3.0);
    vec3 H = normalize(uSun + V);
    float sp = pow(max(dot(n, H), 0.0), 140.0) * sh;
    col = mix(col, uSkyRefl, fr * 0.8) + uSunCol * sp * 1.6;
    alpha = mix(0.78, 0.96, fr) * uAlpha;
  }
  if (wet > 0.0) {
    float fr = 0.1 + 0.9 * pow(1.0 - max(dot(n, V), 0.0), 4.0);
    col = col * (1.0 - 0.35 * wet) + mix(uFog, uSkyRefl, smoothstep(0.0, 0.35, Rv.y)) * fr * 0.55 * wet;
  }
  col += spec;
  // ink edge: walls, car sides and tree edges get a darker rim where they turn away from the camera, like a drawn line
  if (uMat < 1.5 && abs(n.y) < 0.6) col *= 1.0 - 0.4 * (1.0 - smoothstep(0.0, 0.3, abs(dot(n, V))));
  // Leave room for surface detail where sun, lamps and paint reflections add.
  float peak = max(col.r, max(col.g, col.b));
  if (peak > 0.82) {
    float excess = peak - 0.82;
    col *= (0.82 + excess / (1.0 + 3.5 * excess)) / peak;
  }
  float f = smoothstep(uFogRange.x, uFogRange.y, dist);
#ifdef DETAIL
  vec3 fogC = uFog + uSunGlow * pow(max(dot(normalize(vW - uCam), uSun), 0.0), 6.0);   // haze is warmer toward the sun
#else
  vec3 fogC = uFog;
#endif
  gl_FragColor = vec4(grade(mix(col, fogC, f)), alpha);
}`;
const TEX_VS = `
attribute vec3 aPos; attribute vec2 aUV; attribute float aShade;
uniform mat4 uProj, uView, uModel;
varying vec2 vUV; varying vec3 vW; varying float vShade;
void main() { vec4 w = uModel * vec4(aPos, 1.0); vUV = aUV; vW = w.xyz; vShade = aShade; gl_Position = uProj * uView * w; }`;
const TEX_FS = PREC + `
varying vec2 vUV; varying vec3 vW; varying float vShade;
uniform sampler2D uTex; uniform vec3 uCam, uFog, uLight, uGrade; uniform vec2 uFogRange;
vec3 grade(vec3 c) {            // colour grading: a bit more colour and contrast
  float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
  c = clamp(mix(vec3(l), c, uGrade.y) * uGrade.z, 0.0, 1.0);
  return mix(c, c * c * (3.0 - 2.0 * c), uGrade.x);
}
void main() {
  vec3 c = texture2D(uTex, vUV).rgb * vShade * uLight;
  float f = smoothstep(uFogRange.x, uFogRange.y, distance(vW, uCam));
  gl_FragColor = vec4(grade(mix(c, uFog, f)), 1.0);
}`;
const DEPTH_VS = `attribute vec3 aPos; uniform mat4 uLightVP, uModel; void main() { gl_Position = uLightVP * uModel * vec4(aPos, 1.0); }`;
const DEPTH_FS = `precision mediump float; void main() { gl_FragColor = vec4(1.0); }`;

function compile(vs, fs, attrs, unis) {
  const mk = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s)); return s; };
  const p = gl.createProgram();
  gl.attachShader(p, mk(gl.VERTEX_SHADER, vs)); gl.attachShader(p, mk(gl.FRAGMENT_SHADER, fs)); gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
  const loc = { p };
  for (const a of attrs) loc[a] = gl.getAttribLocation(p, a);
  for (const u of unis) loc[u] = gl.getUniformLocation(p, u);
  return loc;
}
const LIT_UNIS = ['uProj', 'uView', 'uModel', 'uShadowMat', 'uSun', 'uSunCol', 'uSkyAmb',
  'uGndAmb', 'uCam', 'uFog', 'uTint', 'uSkyRefl', 'uAlpha', 'uMat', 'uShadowOn', 'uFogRange', 'uShadowTexel', 'uShadow', 'uSunGlow', 'uGrade', 'uNoise', 'uDetail', 'uSoft', 'uHead', 'uHeadDir', 'uLamps', 'uWet'];
const litAttributes = ['aPos', 'aNor', 'aCol', 'aSurface'];
const LP_FULL = compile(LIT_VS, '#define DETAIL\n#define NL 8\n' + LIT_FS, litAttributes, LIT_UNIS); LP_FULL.nl = 8;
const LP_LITE = compile(LIT_VS, '#define NL 4\n' + LIT_FS, litAttributes, LIT_UNIS); LP_LITE.nl = 4;
let LP = LP_FULL;
const TP = compile(TEX_VS, TEX_FS, ['aPos', 'aUV', 'aShade'], ['uProj', 'uView', 'uModel', 'uTex', 'uCam', 'uFog', 'uLight', 'uFogRange', 'uGrade']);
const DP = compile(DEPTH_VS, DEPTH_FS, ['aPos'], ['uLightVP', 'uModel']);

// ---------------------------------------------------------------------
// Buffers and small helpers
// ---------------------------------------------------------------------
function upload(mb, floatsPer = 9) {
  const buf = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buf);
  const count = mb.d.length / floatsPer;
  const tags = mb.surfaceSpans;
  if (!tags || !tags.length) {
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(mb.d), gl.STATIC_DRAW);
    return { buf, count };
  }
  // Only meshes that mix materials pay for an extra component. They still
  // share one buffer and one draw with the full scenery or car body.
  const data = new Float32Array(count * 10);
  for (let k = 0; k < count; k++) {
    for (let j = 0; j < 9; j++) data[k * 10 + j] = mb.d[k * 9 + j];
  }
  for (const span of tags) {
    for (let k = span.start; k < span.end; k++) data[k * 10 + 9] = span.id;
  }
  gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
  return { buf, count, stride: 40 };
}
function free(m) { if (m && m.buf) gl.deleteBuffer(m.buf); }
function perspective(fovy, aspect, near, far) {
  const f = 1 / Math.tan(fovy / 2);
  return new Float32Array([f / aspect, 0, 0, 0, 0, f, 0, 0, 0, 0, (far + near) / (near - far), -1, 0, 0, 2 * far * near / (near - far), 0]);
}
function ortho(l, r, b, t, n, f) {
  return new Float32Array([2 / (r - l), 0, 0, 0, 0, 2 / (t - b), 0, 0, 0, 0, -2 / (f - n), 0, -(r + l) / (r - l), -(t + b) / (t - b), -(f + n) / (f - n), 1]);
}
function lookAt(eye, center, up) {
  const z = norm(sub(eye, center)), x = norm(cross(up, z)), y = cross(z, x);
  return new Float32Array([x[0], y[0], z[0], 0, x[1], y[1], z[1], 0, x[2], y[2], z[2], 0, -dot(x, eye), -dot(y, eye), -dot(z, eye), 1]);
}
const xform = (m, p) => [m[0] * p[0] + m[4] * p[1] + m[8] * p[2] + m[12], m[1] * p[0] + m[5] * p[1] + m[9] * p[2] + m[13], m[2] * p[0] + m[6] * p[1] + m[10] * p[2] + m[14]];
const IDENTITY = m4T(0, 0, 0);

let bound = null;
function bindLit(mesh) {
  if (bound === mesh) return;
  gl.bindBuffer(gl.ARRAY_BUFFER, mesh.buf);
  const stride = mesh.stride || 36;
  gl.enableVertexAttribArray(LP.aPos); gl.vertexAttribPointer(LP.aPos, 3, gl.FLOAT, false, stride, 0);
  gl.enableVertexAttribArray(LP.aNor); gl.vertexAttribPointer(LP.aNor, 3, gl.FLOAT, false, stride, 12);
  gl.enableVertexAttribArray(LP.aCol); gl.vertexAttribPointer(LP.aCol, 3, gl.FLOAT, false, stride, 24);
  if (mesh.stride) {
    gl.enableVertexAttribArray(LP.aSurface); gl.vertexAttribPointer(LP.aSurface, 1, gl.FLOAT, false, stride, 36);
  } else {
    gl.disableVertexAttribArray(LP.aSurface);
    gl.vertexAttrib1f(LP.aSurface, 0);
  }
  bound = mesh;
}
function draw(mesh, model = IDENTITY, tint = [1, 1, 1], alpha = 1, mat = 0, count) {
  if (!mesh || !(count ?? mesh.count)) return;
  bindLit(mesh);
  gl.uniformMatrix4fv(LP.uModel, false, model);
  gl.uniform3fv(LP.uTint, tint); gl.uniform1f(LP.uAlpha, alpha); gl.uniform1f(LP.uMat, mat);
  gl.drawArrays(gl.TRIANGLES, 0, count ?? mesh.count);
}
function drawDepth(mesh, model = IDENTITY) {
  if (!mesh || !mesh.count) return;
  gl.bindBuffer(gl.ARRAY_BUFFER, mesh.buf);
  gl.enableVertexAttribArray(DP.aPos); gl.vertexAttribPointer(DP.aPos, 3, gl.FLOAT, false, mesh.stride || 36, 0);
  gl.uniformMatrix4fv(DP.uModel, false, model);
  gl.drawArrays(gl.TRIANGLES, 0, mesh.count);
  bound = null;
}

// ---------------------------------------------------------------------
// Renderer state
// ---------------------------------------------------------------------
const R = {
  theme: THEMES.valley, world: null, ground: null, props: null, signs: null, water: null, anims: [], sky: null,
  quality: 'high', shadowSize: 0, fbo: null, depthTex: null, colorRb: null,
};
// One reusable mesh for the soft underbody shade and the four tighter tire contacts.
const carShadow = (() => {
  const circle = n => Array.from({ length: n }, (_, i) => [Math.cos(TAU * i / n), Math.sin(TAU * i / n)]);
  const bodyRing = circle(12), tireRing = circle(8);
  // Each sector uses three triangles, and each lit-mesh vertex has nine floats.
  const data = new Float32Array((bodyRing.length + 4 * tireRing.length) * 3 * 3 * 9);
  const surfaceLift = 0.065;  // clear the road paint as well as the deck
  const mesh = { buf: gl.createBuffer(), count: 0 };
  gl.bindBuffer(gl.ARRAY_BUFFER, mesh.buf);
  gl.bufferData(gl.ARRAY_BUFFER, data.byteLength, gl.DYNAMIC_DRAW);
  // The unlit multiply pass only needs position and intensity.
  for (let i = 4; i < data.length; i += 9) data[i] = 1;
  let offset = 0;
  function vertex(p, shade) {
    data[offset] = p[0]; data[offset + 1] = p[1]; data[offset + 2] = p[2];
    data[offset + 6] = data[offset + 7] = data[offset + 8] = shade;
    offset += 9;
  }
  return (car, track, sunShadow) => {
    offset = 0;
    const { M, model: { info } } = car;
    function patch(x, y, z, width, length, angle, ring, reach, strength) {
      const base = xform(M, [x, y, z]), ground = groundAt(track, base);
      if (!ground) return;
      const n = ground.n, height = (base[1] - ground.y) * n[1];
      const alignment = M[4] * n[0] + M[5] * n[1] + M[6] * n[2];
      if (height < -0.35 || height >= reach || alignment < 0.6) return;
      const shade = strength * (1 - smooth(0.025, reach, height));
      const center = [base[0], ground.y + surfaceLift, base[2]];
      const cs = Math.cos(angle), sn = Math.sin(angle);
      function edge(dx, dz, fraction) {
        const px = base[0] + dx * fraction, pz = base[2] + dz * fraction;
        const planeY = ground.y - fraction * (n[0] * dx + n[2] * dz) / n[1];
        const surface = groundAt(track, [px, planeY, pz]);
        return surface && Math.abs(surface.y - planeY) < 0.48 ? [px, surface.y + surfaceLift, pz] : null;
      }
      const rim = [], mid = [];
      for (const [u, v] of ring) {
        const sx = width * u * cs + length * v * sn, sz = length * v * cs - width * u * sn;
        const dx = M[0] * sx + M[8] * sz, dz = M[2] * sx + M[10] * sz;
        let p = edge(dx, dz, 1);
        if (!p) { // Shorten this wedge at a track edge, gap, or drop to another deck.
          let lo = 0, hi = 1;
          p = center;
          for (let i = 0; i < 4; i++) {
            const f = (lo + hi) / 2, q = edge(dx, dz, f);
            if (q) { lo = f; p = q; } else hi = f;
          }
        }
        rim.push(p); mid.push(lerp3(center, p, 0.53));
      }
      const inner = shade * 0.72;
      for (let i = 0; i < rim.length; i++) {
        const j = (i + 1) % rim.length;
        vertex(center, shade); vertex(mid[i], inner); vertex(mid[j], inner);
        vertex(mid[i], inner); vertex(rim[i], 0); vertex(rim[j], 0);
        vertex(mid[i], inner); vertex(rim[j], 0); vertex(mid[j], inner);
      }
    }
    const front = info.wheels[0], rear = info.wheels[2];
    patch(0, 0, (front[2] + rear[2]) / 2, Math.max(front[0], rear[0]) + 0.52,
      (front[2] - rear[2]) / 2 + 1.12, 0, bodyRing, 1.05, sunShadow ? 0.30 : 0.50);
    info.wheels.forEach((w, i) => {
      const r = info.r * info.scales[i];
      patch(w[0], w[1] - r, w[2], r * 0.95, r * 1.25, i < 2 ? car.steer || 0 : 0,
        tireRing, 0.34, sunShadow ? 0.65 : 0.78);
    });
    if (offset) {
      gl.bindBuffer(gl.ARRAY_BUFFER, mesh.buf);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, data.subarray(0, offset)); bound = null;
      draw(mesh, IDENTITY, [1, 1, 1], 1, 4, offset / 9);
    }
  };
})();
const arrow = (() => {
  const mb = new MeshBuilder(), c = [1, 0.45, 0.1];
  mb.quad([-2, 0, -6], [2, 0, -6], [2, 0, 1], [-2, 0, 1], c); mb.tri([-5, 0, 1], [5, 0, 1], [0, 0, 8], c);
  mb.box([-2, -0.4, -6], [2, 0, 1], mul(c, 0.7)); return upload(mb);
})();

const noiseTex = (() => {   // 128 x 128 smooth noise that repeats, for surface detail
  const N = 128, val = new Float32Array(N * N), out = new Uint8Array(N * N);
  let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (const [cells, amp] of [[8, 0.5], [16, 0.28], [32, 0.15], [64, 0.07]]) {
    const g = Array.from({ length: cells * cells }, rnd), at = (x, y) => g[((y % cells + cells) % cells) * cells + ((x % cells + cells) % cells)];
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      const fx = x / N * cells, fy = y / N * cells, ix = Math.floor(fx), iy = Math.floor(fy), tx = smooth(0, 1, fx - ix), ty = smooth(0, 1, fy - iy);
      val[y * N + x] += amp * lerp(lerp(at(ix, iy), at(ix + 1, iy), tx), lerp(at(ix, iy + 1), at(ix + 1, iy + 1), tx), ty);
    }
  }
  let lo = 1e9, hi = -1e9; for (const v of val) { lo = Math.min(lo, v); hi = Math.max(hi, v); }
  for (let k = 0; k < N * N; k++) out[k] = Math.round((val[k] - lo) / (hi - lo) * 255);
  const t = gl.createTexture();
  gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, t);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.LUMINANCE, N, N, 0, gl.LUMINANCE, gl.UNSIGNED_BYTE, out);
  gl.generateMipmap(gl.TEXTURE_2D);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.REPEAT);
  gl.activeTexture(gl.TEXTURE0);
  return t;
})();
// Rings of [radius, brightness] around a centre, as a flat disc facing +z. `wobble` makes the outline
// irregular (a puff of smoke rather than a perfect circle).
function softDisc(rings, n, wobble = 0) {
  const mb = new MeshBuilder();
  let seed = 3; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const lobes = Array.from({ length: n }, () => 1 + (rnd() - 0.5) * wobble);
  const at = (r, k) => { const a = k / n * TAU, w = r === 0 ? 1 : 1 + (lobes[k % n] - 1) * r; return [Math.cos(a) * r * w, Math.sin(a) * r * w, 0]; };
  for (let k = 0; k < n; k++) for (let i = 0; i < rings.length - 1; i++) {
    const [r0, v0] = rings[i], [r1, v1] = rings[i + 1], c0 = [v0, v0, v0], c1 = [v1, v1, v1];
    if (r0 === 0) mb.triC([0, 0, 0], at(r1, k), at(r1, k + 1), c0, c1, c1);
    else { mb.triC(at(r0, k), at(r1, k), at(r1, k + 1), c0, c1, c1); mb.triC(at(r0, k), at(r1, k + 1), at(r0, k + 1), c0, c1, c0); }
  }
  return upload(mb);
}
const glowMesh = softDisc([[0, 1], [0.16, 0.78], [0.38, 0.34], [0.66, 0.09], [1, 0]], 16);   // a light: bright core, soft halo
const puffMesh = softDisc([[0, 1], [0.45, 0.72], [1, 0]], 11, 0.5);                           // smoke and dust
const STREAK_N = 56, streakBuf = gl.createBuffer(), streakData = new Float32Array(STREAK_N * 54), streakMesh = { buf: streakBuf, count: 0 };
gl.bindBuffer(gl.ARRAY_BUFFER, streakBuf); gl.bufferData(gl.ARRAY_BUFFER, streakData.byteLength, gl.DYNAMIC_DRAW);
const streakList = Array.from({ length: STREAK_N }, () => ({ a: Math.random() * TAU, r: 0.35 + Math.random() * 1.3, sp: 0.6 + Math.random() * 0.8, w: 0.6 + Math.random() * 0.8 }));
function updateStreaks(amount, dt, aspect) {   // thin lines flying out from the middle of the screen at high speed
  let o = 0;
  for (const s of streakList) {
    s.r += dt * s.sp * (1.2 + amount * 4.5);
    if (s.r > 1.9) { s.r = 0.38 + Math.random() * 0.25; s.a = Math.random() * TAU; }
    const ca = Math.cos(s.a), sa = Math.sin(s.a), L = 0.06 + amount * 0.26 * s.sp, wd = 0.0032 * s.w * (1 + amount);
    const fade = clamp((s.r - 0.38) / 0.45, 0, 1) * amount * 0.55;
    const p0 = [ca * s.r, 0.06 + sa * s.r * aspect, 0], p1 = [ca * (s.r + L), 0.06 + sa * (s.r + L) * aspect, 0], tv = [-sa * wd, ca * wd * aspect, 0];
    const q = [sub(p0, tv), add(p0, tv), add(p1, tv), sub(p1, tv)], c = [0, fade * 0.15, fade, fade];
    for (const k of [0, 1, 2, 0, 2, 3]) { streakData.set([q[k][0], q[k][1], 0, 0, 0, 1, c[k], c[k], c[k]], o); o += 9; }
  }
  streakMesh.count = o / 9;
  gl.bindBuffer(gl.ARRAY_BUFFER, streakBuf); gl.bufferSubData(gl.ARRAY_BUFFER, 0, streakData.subarray(0, o)); bound = null;
}

function buildSky(th) {
  const mb = new MeshBuilder(), Rr = 2800, segU = 36, segV = 16;
  const colAt = dir => {
    const e = dir[1];
    const c = e < 0 ? th.fog : lerp3(lerp3(th.fog, th.skyMid, clamp(e / 0.14, 0, 1)), th.skyTop, clamp((e - 0.14) / 0.6, 0, 1));
    const s = Math.max(0, dot(dir, th.sun));
    return lerp3(c, th.glow || [1.0, 0.95, 0.82], (Math.pow(s, 12) * 0.85 + Math.pow(s, 3) * 0.12) * (th.glowAmt ?? 1));
  };
  const dirAt = (u, v) => {
    const e = -0.3 + (Math.PI / 2 + 0.3) * Math.pow(v / segV, 1.7), a = u / segU * TAU;
    return [Math.cos(e) * Math.cos(a), Math.sin(e), Math.cos(e) * Math.sin(a)];
  };
  for (let v = 0; v < segV; v++) for (let u = 0; u < segU; u++) {
    const d00 = dirAt(u, v), d10 = dirAt(u + 1, v), d11 = dirAt(u + 1, v + 1), d01 = dirAt(u, v + 1);
    mb.triC(mul(d00, Rr), mul(d10, Rr), mul(d11, Rr), colAt(d00), colAt(d10), colAt(d11));
    mb.triC(mul(d00, Rr), mul(d11, Rr), mul(d01, Rr), colAt(d00), colAt(d11), colAt(d01));
  }
  if (th.stars) {   // night sky: stars and the moon
    let seed = 11; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    for (let k = 0; k < 420; k++) {
      const e = Math.asin(0.08 + rnd() * 0.92), a = rnd() * TAU, d = [Math.cos(e) * Math.cos(a), Math.sin(e), Math.cos(e) * Math.sin(a)];
      const sz = 3 + rnd() * 5, b = 0.5 + rnd() * 0.6, rt = norm(cross(d, UP)), up = cross(rt, d), p = mul(d, Rr * 0.97);
      mb.tri(add(p, mul(rt, -sz)), add(p, mul(rt, sz)), add(p, mul(up, sz * 1.6)), [b, b, b * 1.1]);
    }
    const md = norm(th.sun), rt = norm(cross(md, UP)), up = cross(rt, md), mc = mul(md, Rr * 0.95);
    for (let k = 0; k < 16; k++) {
      const a0 = k / 16 * TAU, a1 = (k + 1) / 16 * TAU, R2 = 70;
      mb.tri(mc, add(mc, add(mul(rt, Math.cos(a0) * R2), mul(up, Math.sin(a0) * R2))), add(mc, add(mul(rt, Math.cos(a1) * R2), mul(up, Math.sin(a1) * R2))), [0.92, 0.94, 1.0]);
    }
  }
  return upload(mb);
}

function setWorld(world) {
  for (const k of ['ground', 'props', 'signs', 'water', 'sky', 'emissive']) free(R[k]);
  for (const s of R.tileSigns || []) free(s.m);
  // Endless Rush: each road piece's signs move with the piece
  R.tileSigns = (world.tileSigns || []).map(s => ({ m: upload(s.mesh, 6), fn: s.fn }));
  for (const a of R.anims) free(a.m);
  R.world = world; R.theme = world.theme; R.lamps = world.lamps || [];
  R.ground = upload(world.ground); R.props = upload(world.props); R.signs = upload(world.signs, 6);
  R.water = world.water.d.length ? upload(world.water) : null;
  R.emissive = world.emissive && world.emissive.d.length ? upload(world.emissive) : null;
  R.anims = world.anims.map(a => ({ m: upload(a.mesh), fn: a.fn, noShadow: a.noShadow, sim: a.sim }));
  R.sky = buildSky(world.theme);
  clearSkids(); parts.length = 0;
}
// car meshes are cached per style and colours (the player, ghosts and other racers can differ)
const carCache = new Map();
const maxCachedLooks = 32;
const lookIndex = (value, palette) => Number.isInteger(value) && value >= 0 && value < palette.length ? value : 0;
function carModelFor(style, paint, accent, wheel = 0, sticker = 0) {
  style = lookIndex(style, CAR_STYLES); paint = lookIndex(paint, PAINTS); accent = lookIndex(accent, ACCENTS);
  wheel = lookIndex(wheel, WHEELS); sticker = lookIndex(sticker, STICKERS);
  const key = style + '|' + paint + '|' + accent + '|' + wheel + '|' + sticker;
  if (!carCache.has(key)) {
    const m = buildCarModel(style, PAINTS[paint], ACCENTS[accent], wheel, sticker);
    // Racing and replay actors can still hold older meshes. Drop only the cache's reference.
    if (carCache.size >= maxCachedLooks) carCache.delete(carCache.keys().next().value);
    carCache.set(key, { body: upload(m.body), wheel: upload(m.wheel), info: m });
  }
  return carCache.get(key);
}

const dummyTex = gl.createTexture();
gl.bindTexture(gl.TEXTURE_2D, dummyTex);
gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([255, 255, 255, 255]));

// sign texture atlas (redrawn when the web fonts arrive)
const atlasCanvas = document.createElement('canvas'); atlasCanvas.width = atlasCanvas.height = 1024;
const atlasTex = gl.createTexture();
function refreshAtlas() {
  drawAtlas(atlasCanvas);
  gl.bindTexture(gl.TEXTURE_2D, atlasTex);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, atlasCanvas);
  gl.generateMipmap(gl.TEXTURE_2D);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  if (EXT_ANISO) gl.texParameterf(gl.TEXTURE_2D, EXT_ANISO.TEXTURE_MAX_ANISOTROPY_EXT, Math.min(8, gl.getParameter(EXT_ANISO.MAX_TEXTURE_MAX_ANISOTROPY_EXT)));
}
refreshAtlas();
if (document.fonts && document.fonts.load) {
  Promise.race([Promise.all([document.fonts.load('64px "Open Sans ExtraBold"'), document.fonts.load('600 40px "Open Sans Condensed Bold"')]),
                new Promise(r => setTimeout(r, 4000))]).then(refreshAtlas, refreshAtlas);
}

// ---------------------------------------------------------------------
// Sun shadows (shadow map that follows the car)
// ---------------------------------------------------------------------
function setQuality(q) {
  R.quality = q; LP = q === 'low' ? LP_LITE : LP_FULL; bound = null;
  const size = !EXT_DEPTH ? 0 : q === 'high' ? 2048 : q === 'medium' ? 1024 : 0;
  if (size === R.shadowSize) return;
  if (R.fbo) { gl.deleteFramebuffer(R.fbo); gl.deleteTexture(R.depthTex); gl.deleteRenderbuffer(R.colorRb); R.fbo = null; }
  R.shadowSize = 0;
  if (!size) return;
  const tex = gl.createTexture();
  gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.DEPTH_COMPONENT, size, size, 0, gl.DEPTH_COMPONENT, gl.UNSIGNED_INT, null);
  for (const [p, v] of [[gl.TEXTURE_MIN_FILTER, gl.NEAREST], [gl.TEXTURE_MAG_FILTER, gl.NEAREST], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, p, v);
  const rb = gl.createRenderbuffer();
  gl.bindRenderbuffer(gl.RENDERBUFFER, rb); gl.renderbufferStorage(gl.RENDERBUFFER, gl.RGBA4, size, size);
  const fbo = gl.createFramebuffer();
  gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, tex, 0);
  gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.RENDERBUFFER, rb);
  const ok = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
  gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.activeTexture(gl.TEXTURE0);
  if (!ok) { gl.deleteFramebuffer(fbo); gl.deleteTexture(tex); gl.deleteRenderbuffer(rb); return; }
  R.fbo = fbo; R.depthTex = tex; R.colorRb = rb; R.shadowSize = size;
}
function shadowMatrices(center, sun) {
  const half = 105, texel = 2 * half / R.shadowSize;
  const zf = norm(sun), xr = norm(cross(UP, zf)), yu = cross(zf, xr);
  const cr = dot(center, xr), cu = dot(center, yu);
  const c2 = add(center, add(mul(xr, Math.round(cr / texel) * texel - cr), mul(yu, Math.round(cu / texel) * texel - cu)));
  const vp = m4mul(ortho(-half, half, -half, half, 1, 800), lookAt(add(c2, mul(zf, 380)), c2, UP));
  const bias = new Float32Array([0.5, 0, 0, 0, 0, 0.5, 0, 0, 0, 0, 0.5, 0, 0.5, 0.5, 0.5, 1]);
  return { vp, mat: m4mul(bias, vp) };
}

// ---------------------------------------------------------------------
// Particles, skid marks, falling snow / dust / pollen
// ---------------------------------------------------------------------
const parts = [];
function spawn(p, v, life, size, grow, tint, alpha, rise = 0) {
  const max = R.quality === 'low' ? 80 : 260;
  if (parts.length > max) parts.shift();
  parts.push({ p, v, life, max: life, size, grow, tint, alpha, rise, rot: Math.random() * TAU, spin: (Math.random() - 0.5) * 2.4 });
}
function updateParts(dt) {
  for (let k = parts.length - 1; k >= 0; k--) {
    const q = parts[k]; q.life -= dt;
    if (q.life <= 0) { parts.splice(k, 1); continue; }
    q.p = add(q.p, mul(q.v, dt)); q.v = mul(q.v, Math.exp(-2.5 * dt)); q.v[1] += q.rise * dt;
  }
}
const SKID_MAX = 1000, skidBuf = gl.createBuffer();
gl.bindBuffer(gl.ARRAY_BUFFER, skidBuf); gl.bufferData(gl.ARRAY_BUFFER, SKID_MAX * 54 * 4, gl.DYNAMIC_DRAW);
const skidMesh = { buf: skidBuf, count: 0 };
let skidHead = 0, skidCount = 0;
function clearSkids() { skidHead = 0; skidCount = 0; }
function addSkid(a, b, n, col) {
  const dir = norm(sub(b, a)), side = mul(norm(cross(dir, n)), 0.2);
  const lift = mul(n, 0.035), p = [add(sub(a, side), lift), add(add(a, side), lift), add(add(b, side), lift), add(sub(b, side), lift)];
  const data = new Float32Array(54); let o = 0;
  for (const q of [p[0], p[1], p[2], p[0], p[2], p[3]]) { data.set([q[0], q[1], q[2], n[0], n[1], n[2], col[0], col[1], col[2]], o); o += 9; }
  gl.bindBuffer(gl.ARRAY_BUFFER, skidBuf); gl.bufferSubData(gl.ARRAY_BUFFER, skidHead * 216, data); bound = null;
  skidHead = (skidHead + 1) % SKID_MAX; skidCount = Math.min(SKID_MAX, skidCount + 1);
}
const AMB_MAX = 700, ambBuf = gl.createBuffer(), ambData = new Float32Array(AMB_MAX * 54);
gl.bindBuffer(gl.ARRAY_BUFFER, ambBuf); gl.bufferData(gl.ARRAY_BUFFER, ambData.byteLength, gl.DYNAMIC_DRAW);
const ambMesh = { buf: ambBuf, count: 0 }, amb = [];
function updateAmbient(dt, eye, view) {
  const kind = R.theme.ambient, rain = kind === 'rain';
  const n = rain ? (R.quality === 'low' ? 160 : R.quality === 'medium' ? 380 : 620) : R.quality === 'low' || kind === 'none' ? 0 : R.quality === 'medium' ? (kind === 'snow' ? 300 : 60) : (kind === 'snow' ? 550 : 110);
  const box = rain ? 28 : 46;
  while (amb.length < n) amb.push({ p: [eye[0] + (Math.random() - 0.5) * box * 2, eye[1] + (Math.random() - 0.5) * box, eye[2] + (Math.random() - 0.5) * box * 2], ph: Math.random() * TAU });
  amb.length = Math.min(amb.length, n);
  const right = [view[0], view[4], view[8]], up = [view[1], view[5], view[9]];
  const sz = kind === 'snow' ? 0.032 : 0.021;
  const col = kind === 'snow' ? [1, 1, 1] : kind === 'dust' ? [0.95, 0.82, 0.62] : rain ? [0.78, 0.83, 0.92] : [1, 0.97, 0.75];
  let o = 0;
  for (const a of amb) {
    a.ph += dt;
    if (rain) a.p[1] -= 30 * dt;
    else if (kind === 'snow') { a.p[1] -= 4 * dt; a.p[0] += Math.sin(a.ph * 1.3) * 0.8 * dt; a.p[2] += 1.2 * dt; }
    else if (kind === 'dust') { a.p[0] += 3.5 * dt; a.p[1] += Math.sin(a.ph) * 0.4 * dt; }
    else { a.p[1] += Math.sin(a.ph * 0.7) * 0.5 * dt; a.p[0] += Math.cos(a.ph * 0.4) * 0.6 * dt; }
    for (let k = 0; k < 3; k++) {   // wrap around the camera
      const lim = k === 1 ? box / 2 : box;
      if (a.p[k] - eye[k] > lim) a.p[k] -= lim * 2; else if (a.p[k] - eye[k] < -lim) a.p[k] += lim * 2;
    }
    const dd = len(sub(a.p, eye));
    if (dd < (rain ? 2.5 : 5)) continue;        // flakes right in front of the lens look like big squares
    const r = mul(right, rain ? 0.014 : sz * 3), u = rain ? [0, 0.55, 0] : mul(up, sz * 3), p = a.p;
    const q = [sub(sub(p, r), u), sub(add(p, r), u), add(add(p, r), u), add(sub(p, r), u)];
    for (const v of [q[0], q[1], q[2], q[0], q[2], q[3]]) { ambData.set([v[0], v[1], v[2], 0, 1, 0, col[0], col[1], col[2]], o); o += 9; }
  }
  ambMesh.count = o / 9;
  if (o) { gl.bindBuffer(gl.ARRAY_BUFFER, ambBuf); gl.bufferSubData(gl.ARRAY_BUFFER, 0, ambData.subarray(0, o)); bound = null; }
}

// ---------------------------------------------------------------------
// Drawing a car: body with lean, wheels that spin and steer
// ---------------------------------------------------------------------
function carParts(cm, M, s) {
  const info = cm.info, out = [];
  out.push({ m: cm.body, M: m4mul(M, m4mul(m4T(0, 0.55 + (s.susp || 0), 0), m4mul(m4Rz(s.roll || 0), m4mul(m4Rx((s.pitch || 0) - (s.susp || 0) * 0.12), m4T(0, -0.55, 0))))), mat: 1 });
  info.wheels.forEach((w, k) => {
    let wm = m4mul(M, m4T(w[0], w[1], w[2]));
    if (k < 2) wm = m4mul(wm, m4Ry(s.steer || 0));
    wm = m4mul(wm, m4Rx(s.spin || 0));
    if (info.scales[k] !== 1) wm = m4mul(wm, m4S(info.scales[k]));
    out.push({ m: cm.wheel, M: wm, mat: 0 });
  });
  return out;
}

// ---------------------------------------------------------------------
// One frame
// ---------------------------------------------------------------------
function renderFrame(v) {
  const th = R.theme;
  const dpr = Math.min(window.devicePixelRatio || 1, R.quality === 'high' ? 2 : R.quality === 'medium' ? 1.5 : 1);
  const w = Math.floor(canvas.clientWidth * dpr), h = Math.floor(canvas.clientHeight * dpr);
  if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
  const proj = perspective(v.fov * Math.PI / 180, w / h, 0.3, 3600), view = lookAt(v.eye, v.target, v.up || UP);
  const carList = v.car ? carParts(v.car.model, v.car.M, v.car) : [];
  for (const p of v.peers || []) carList.push(...carParts(p.model, p.M, p));
  const animT = a => a.sim ? v.simTime : v.time;

  // ---- shadow pass
  let sm = null;
  if (!v.flatMenuLight && R.shadowSize && R.fbo) {
    sm = shadowMatrices(v.shadowCenter || v.target, th.sun);
    gl.bindFramebuffer(gl.FRAMEBUFFER, R.fbo);
    gl.viewport(0, 0, R.shadowSize, R.shadowSize);
    gl.clear(gl.DEPTH_BUFFER_BIT | gl.COLOR_BUFFER_BIT);
    gl.enable(gl.DEPTH_TEST); gl.depthMask(true); gl.disable(gl.BLEND);
    gl.useProgram(DP.p); gl.uniformMatrix4fv(DP.uLightVP, false, sm.vp);
    for (let i = 0; i < 8; i++) gl.disableVertexAttribArray(i);   // only the position is used here
    gl.enable(gl.POLYGON_OFFSET_FILL); gl.polygonOffset(1.5, 3);
    drawDepth(R.props);
    for (const a of R.anims) if (!a.noShadow) drawDepth(a.m, a.fn(animT(a)));
    for (const c of carList) drawDepth(c.m, c.M);
    gl.disable(gl.POLYGON_OFFSET_FILL);
    gl.disableVertexAttribArray(DP.aPos);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }

  // ---- main pass
  gl.viewport(0, 0, w, h);
  gl.clearColor(th.fog[0], th.fog[1], th.fog[2], 1);
  gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
  gl.useProgram(LP.p); bound = null;
  gl.uniformMatrix4fv(LP.uProj, false, proj); gl.uniformMatrix4fv(LP.uView, false, view);
  gl.uniform3fv(LP.uCam, v.eye); gl.uniform3fv(LP.uSun, th.sun); gl.uniform3fv(LP.uSunCol, th.sunCol);
  gl.uniform3fv(LP.uSkyAmb, th.skyAmb); gl.uniform3fv(LP.uGndAmb, th.gndAmb); gl.uniform3fv(LP.uFog, th.fog);
  gl.uniform3fv(LP.uSkyRefl, lerp3(th.skyMid, th.fog, 0.35));
  gl.uniform2fv(LP.uFogRange, th.fogRange);
  const gradeU = th.grade || [0.2, 1.1, 1.0];
  gl.uniform3fv(LP.uGrade, gradeU); gl.uniform3fv(LP.uSunGlow, mul(sub([1.0, 0.92, 0.76], th.fog), 0.38));
  gl.uniform1f(LP.uShadowOn, sm ? 1 : 0);
  gl.uniform1f(LP.uWet, th.wet || 0);
  const hd = v.head;
  gl.uniform4fv(LP.uHead, hd ? [hd.pos[0], hd.pos[1], hd.pos[2], hd.on] : [0, 0, 0, 0]); gl.uniform3fv(LP.uHeadDir, hd ? hd.dir : [0, 0, 1]);
  const lampData = new Float32Array(LP.nl * 4), lc = v.shadowCenter || v.target;
  if (R.lamps.length) {
    const near = R.lamps.map(p => [p, (p[0] - lc[0]) ** 2 + (p[1] - lc[1]) ** 2 + (p[2] - lc[2]) ** 2]).sort((a, b) => a[1] - b[1]).slice(0, LP.nl);
    near.forEach(([p], k) => lampData.set([p[0], p[1], p[2], 1], k * 4));
  }
  gl.uniform4fv(LP.uLamps, lampData);
  gl.uniformMatrix4fv(LP.uShadowMat, false, sm ? sm.mat : IDENTITY);
  gl.uniform2fv(LP.uShadowTexel, [1 / (R.shadowSize || 1), 1 / (R.shadowSize || 1)]);
  gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, sm ? R.depthTex : dummyTex); gl.uniform1i(LP.uShadow, 1);
  gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, noiseTex); gl.uniform1i(LP.uNoise, 2);
  gl.uniform1f(LP.uDetail, 1); gl.uniform1f(LP.uSoft, R.quality === 'high' ? 1 : 0);
  gl.activeTexture(gl.TEXTURE0);

  gl.disable(gl.DEPTH_TEST); gl.depthMask(false); gl.disable(gl.BLEND);
  draw(R.sky, m4T(v.eye[0], v.eye[1], v.eye[2]), [1, 1, 1], 1, 3);
  gl.enable(gl.DEPTH_TEST); gl.depthMask(true);
  draw(R.ground); draw(R.props);
  if (R.emissive) draw(R.emissive, IDENTITY, [1, 1, 1], 1, 5);
  for (const a of R.anims) draw(a.m, a.fn(animT(a)));
  for (const c of carList) draw(c.m, c.M, [1, 1, 1], 1, c.mat);

  // signs
  gl.useProgram(TP.p);
  gl.uniformMatrix4fv(TP.uProj, false, proj); gl.uniformMatrix4fv(TP.uView, false, view);
  gl.uniform3fv(TP.uCam, v.eye); gl.uniform3fv(TP.uFog, th.fog); gl.uniform2fv(TP.uFogRange, th.fogRange);
  gl.uniform3fv(TP.uLight, th.signLight || lerp3([0.95, 0.95, 0.95], th.sunCol, 0.15)); gl.uniform3fv(TP.uGrade, gradeU);
  gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, atlasTex); gl.uniform1i(TP.uTex, 0);
  gl.uniformMatrix4fv(TP.uModel, false, IDENTITY);
  const signSets = [];
  if (R.signs && R.signs.count) signSets.push([R.signs, IDENTITY]);
  for (const s of R.tileSigns || []) if (s.m && s.m.count) signSets.push([s.m, s.fn()]);
  if (signSets.length) {
    for (const [mesh, model] of signSets) {
      gl.uniformMatrix4fv(TP.uModel, false, model);
      gl.bindBuffer(gl.ARRAY_BUFFER, mesh.buf);
      gl.enableVertexAttribArray(TP.aPos); gl.vertexAttribPointer(TP.aPos, 3, gl.FLOAT, false, 24, 0);
      gl.enableVertexAttribArray(TP.aUV); gl.vertexAttribPointer(TP.aUV, 2, gl.FLOAT, false, 24, 12);
      gl.enableVertexAttribArray(TP.aShade); gl.vertexAttribPointer(TP.aShade, 1, gl.FLOAT, false, 24, 20);
      gl.drawArrays(gl.TRIANGLES, 0, mesh.count);
    }
    gl.disableVertexAttribArray(TP.aShade);
  }

  // see-through things
  gl.useProgram(LP.p); bound = null;
  gl.enable(gl.BLEND); gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  if (R.water) { gl.depthMask(true); draw(R.water, IDENTITY, [1, 1, 1], 1, 2); }
  gl.depthMask(false);
  gl.enable(gl.POLYGON_OFFSET_FILL); gl.polygonOffset(-2, -4);
  if (skidCount) draw(skidMesh, IDENTITY, [1, 1, 1], 0.42, 0, skidCount * 6);
  if (v.car && v.contactTrack) {
    gl.blendFunc(gl.ZERO, gl.ONE_MINUS_SRC_COLOR);
    carShadow(v.car, v.contactTrack, !!sm);
    gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  }
  gl.disable(gl.POLYGON_OFFSET_FILL);
  if (parts.length) {   // smoke and dust: soft puffs that face the camera, lit by the sun and the sky
    const rt = [view[0], view[4], view[8]], upv = [view[1], view[5], view[9]], fw = [view[2], view[6], view[10]];
    const light = th.skyAmb.map((a, i) => Math.min(1.12, a * 0.95 + th.sunCol[i] * 0.5));
    for (const q of parts) {
      const t = 1 - q.life / q.max, s = (q.size + q.grow * t) * 1.6, a = q.rot + q.spin * t;
      const c = Math.cos(a) * s, sn = Math.sin(a) * s;
      const x = [rt[0] * c + upv[0] * sn, rt[1] * c + upv[1] * sn, rt[2] * c + upv[2] * sn];
      const y = [upv[0] * c - rt[0] * sn, upv[1] * c - rt[1] * sn, upv[2] * c - rt[2] * sn];
      const fire = q.tint[0] > 1;   // boost flames glow by themselves
      const tint = fire ? mul(q.tint, th.unlit ?? 1) : [q.tint[0] * light[0], q.tint[1] * light[1], q.tint[2] * light[2]];
      const fade = smooth(0, 0.1, t) * Math.pow(1 - t, 1.25);
      draw(puffMesh, new Float32Array([x[0], x[1], x[2], 0, y[0], y[1], y[2], 0, fw[0], fw[1], fw[2], 0, q.p[0], q.p[1], q.p[2], 1]),
        tint, Math.min(1, q.alpha * 1.9) * fade, 6);
    }
  }
  for (const gh of v.ghosts || []) for (const c of carParts(gh.model, gh.M, gh)) draw(c.m, c.M, gh.tint || [0.9, 1.35, 2.1], gh.a, 0);
  if (v.cursor) draw(arrow, v.cursor.M, v.cursor.tint, 0.85, 3);
  updateAmbient(v.dt, v.eye, view);
  const ambK = th.ambient === 'rain' ? (th.night ? 0.45 : 0.8) : th.night ? 0.6 : 1;
  if (ambMesh.count) draw(ambMesh, IDENTITY, [ambK, ambK, ambK], th.ambient === 'snow' ? 0.65 : th.ambient === 'rain' ? 0.32 : 0.36, 3);
  gl.blendFunc(gl.ONE, gl.ONE);   // lights add brightness on top
  if ((v.glows && v.glows.length) || R.lamps.length) {
    v.glows = v.glows || [];
    const rt = [view[0], view[4], view[8]], upv = [view[1], view[5], view[9]], fw = [view[2], view[6], view[10]];
    const lampGlows = [];
    if (R.lamps.length) for (const p of R.lamps) { const d = len(sub(p, v.eye)); if (d < 320) lampGlows.push({ p, size: 1.7, col: [0.95, 0.68, 0.4] }, { p, size: 6, col: th.wet || th.cond.weather === 'fog' ? [0.16, 0.11, 0.06] : [0.07, 0.05, 0.03] }); }
    for (const g of v.glows.concat(lampGlows)) {
      const p = add(g.p, mul(norm(sub(v.eye, g.p)), 0.3)), s = g.size;   // nudged toward the eye, so the car body doesn't hide it
      draw(glowMesh, new Float32Array([rt[0] * s, rt[1] * s, rt[2] * s, 0, upv[0] * s, upv[1] * s, upv[2] * s, 0, fw[0], fw[1], fw[2], 0, p[0], p[1], p[2], 1]), g.col, 1, 4);
    }
  }
  if (v.streaks > 0.01) {
    updateStreaks(v.streaks, v.dt, w / h);
    gl.disable(gl.DEPTH_TEST);
    gl.uniformMatrix4fv(LP.uProj, false, IDENTITY); gl.uniformMatrix4fv(LP.uView, false, IDENTITY);
    draw(streakMesh, IDENTITY, [1, 1, 1], 1, 4);
    gl.enable(gl.DEPTH_TEST);
  }
  gl.depthMask(true); gl.disable(gl.BLEND);
  return { proj, view };
}

// grab the picture that was just drawn (call right after renderFrame, in the same frame)
function capturePNG() {
  const url = canvas.toDataURL('image/png'), bin = atob(url.split(',')[1]), out = new Uint8Array(bin.length);
  for (let k = 0; k < bin.length; k++) out[k] = bin.charCodeAt(k);
  return { url, bytes: out };
}
