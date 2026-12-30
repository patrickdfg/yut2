// TV용 고해상도 3D 장면: 황혼의 물결 위에 떠 있는 나전·금장 윷판, 사신 말, 신앙 특수 칸 랜드마크,
// 3D 윷가락 던지기, 입자·카메라 연출. UI·규칙은 game.js / rules.js 가 맡는다.
import * as THREE from 'three';
import { NODES, SPECIAL_SPACES, TEAM_PRESETS, BOARD_HALF, getForwardChain } from './rules.js';

const T3 = THREE;
const V = (x, y, z) => new T3.Vector3(x, y, z);
const rnd = (a = 1, b) => (b === undefined ? Math.random() * a : a + Math.random() * (b - a));
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const lerp = (a, b, t) => a + (b - a) * t;
const damp = (cur, target, rate, dt) => cur + (target - cur) * (1 - Math.exp(-rate * dt));

const TOP = 0.44; // 칸 윗면(말이 서는 곳) 높이
const TILE_H = 0.1; // 특수 칸 타일 두께
const STACK_DY = 0.82; // 업힌 말 층 간격
const MAT_Y = 0.95; // 윷 던지는 멍석 윗면 높이
const MAT_Z = 7.75;
const MAT_R = 2.0;
const SL = 2.0; // 윷가락 길이
const SR = 0.235; // 윷가락 반지름
const WATER_Y = -1.55;
const GOAL_POS = [0, 1.15, -6.46];
const DOCK_POS = [[-6.85, 3.6], [6.85, -0.85], [6.85, -3.55], [-6.85, 0.8]];
const DOCK_TOP = 0.12;
const DOCK_SLOTS = [[-0.3, -0.27], [0.3, -0.27], [-0.3, 0.27], [0.3, 0.27]];
const DEFAULT_PITCH = 1.13; // 판 윗면을 내려다보는 각도 (측면 노출 최소)
const BOARD_LOOK = V(0, 0.25, 0.15);

const ease = {
  io: t => t * t * (3 - 2 * t),
  out: t => 1 - (1 - t) ** 3,
  back: t => 1 + 2.7 * (t - 1) ** 3 + 1.7 * (t - 1) ** 2,
  lin: t => t,
};

function hexA(hex, a) {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
}

export function createScene(canvas) {
  const calm = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

  /* ---------------------------------------------------------------- renderer */
  const renderer = new T3.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  // CSS 좌표는 유지하고 실제 그리기 버퍼만 화면 배율에 맞춘다.
  let lastDpr = 0;
  function sizeRenderer(w, h) {
    lastDpr = window.devicePixelRatio || 1;
    const ratio = Math.min(Math.max(1, lastDpr), 3, Math.sqrt(8294400 / (w * h)));
    renderer.setDrawingBufferSize(Math.round(w * ratio), Math.round(h * ratio), 1);
  }
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = T3.PCFSoftShadowMap;
  renderer.toneMapping = T3.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.08;
  renderer.outputColorSpace = T3.SRGBColorSpace;

  const scene = new T3.Scene();
  scene.fog = new T3.FogExp2('#2e2c5e', 0.0075);
  const camera = new T3.PerspectiveCamera(36, 1, 0.3, 500);

  /* ---------------------------------------------------------------- tweens */
  const tweens = [];
  const tween = (d, f, e = ease.io) => new Promise(r => tweens.push({ d: Math.max(0.0001, d), f, e, t: 0, r }));
  const wait = d => tween(d, () => {});

  /* ---------------------------------------------------------------- canvas textures */
  const redraws = [];
  function makeCanvas(w, h, draw) {
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    draw(c.getContext('2d'), w, h);
    return c;
  }
  function makeTex(w, h, draw, opts = {}) {
    const c = makeCanvas(w, h, draw);
    const t = new T3.CanvasTexture(c);
    t.colorSpace = T3.SRGBColorSpace;
    t.anisotropy = opts.anisotropy ?? 8;
    if (opts.repeat) { t.wrapS = t.wrapT = T3.RepeatWrapping; }
    if (opts.redraw !== false) redraws.push(() => { draw(c.getContext('2d'), w, h); t.needsUpdate = true; });
    return t;
  }
  let fontsDone = false;
  const redrawAllText = () => { if (fontsDone) return; fontsDone = true; for (const f of redraws) { try { f(); } catch (e) { /* ignore */ } } };
  if (document.fonts && document.fonts.ready) {
    document.fonts.ready.then(redrawAllText).catch(() => {});
    Promise.all([document.fonts.load('40px "Do Hyeon"', '윷놀이'), document.fonts.load('40px Dokdo', '윷')]).then(redrawAllText).catch(() => {});
  }
  setTimeout(redrawAllText, 3500);

  /* ---------------------------------------------------------------- environment map */
  {
    const es = new T3.Scene();
    const add = (c, x, y, z, w, h, i) => {
      const m = new T3.Mesh(new T3.PlaneGeometry(w, h), new T3.MeshBasicMaterial({ color: new T3.Color(c).multiplyScalar(i), side: T3.DoubleSide }));
      m.position.set(x, y, z); m.lookAt(0, 0, 0); es.add(m);
    };
    es.background = new T3.Color('#1a2742');
    add('#ffd9a0', -6, 10, -8, 14, 6, 4.5);
    add('#ffe9d0', 8, 9, 6, 8, 6, 3.0);
    add('#3a6f8a', 0, -8, 0, 60, 60, 1.0);
    add('#ff8a5a', 10, 3, -5, 6, 5, 2.2);
    const pm = new T3.PMREMGenerator(renderer);
    scene.environment = pm.fromScene(es, 0.04).texture;
    pm.dispose();
  }

  /* ---------------------------------------------------------------- lights */
  scene.add(new T3.HemisphereLight('#ffd9b4', '#12394a', 0.7));
  const sunLight = new T3.DirectionalLight('#ffd0a0', 3.0);
  sunLight.position.set(-14, 20, -8);
  sunLight.castShadow = true;
  sunLight.shadow.mapSize.set(2048, 2048);
  Object.assign(sunLight.shadow.camera, { left: -9.5, right: 9.5, top: 9.5, bottom: -9.5, near: 1, far: 70 });
  sunLight.shadow.bias = -0.0005;
  sunLight.shadow.normalBias = 0.035;
  scene.add(sunLight, sunLight.target);
  const fillLight = new T3.DirectionalLight('#9db9ff', 0.5);
  fillLight.position.set(10, 14, 16);
  scene.add(fillLight);
  const rimLight = new T3.DirectionalLight('#a8d4ff', 0.9); // 뒤쪽 차가운 림라이트 — 입체 윤곽
  rimLight.position.set(9, 5, -13);
  scene.add(rimLight);
  const warmLight = new T3.PointLight('#ffd7a0', 65, 34, 2);
  warmLight.position.set(0, 7, 5.5);
  scene.add(warmLight);

  /* ---------------------------------------------------------------- sky */
  {
    const skyMat = new T3.ShaderMaterial({
      side: T3.BackSide, depthWrite: false, fog: false,
      uniforms: {},
      vertexShader: `varying vec3 vP; void main(){ vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      fragmentShader: `varying vec3 vP;
        void main(){
          vec3 d = normalize(vP);
          float y = d.y;
          vec3 c = mix(vec3(0.99,0.72,0.46), vec3(0.90,0.47,0.34), smoothstep(0.0, 0.10, y));
          c = mix(c, vec3(0.45,0.30,0.52), smoothstep(0.08, 0.28, y));
          c = mix(c, vec3(0.13,0.15,0.36), smoothstep(0.24, 0.55, y));
          c = mix(c, vec3(0.04,0.06,0.19), smoothstep(0.5, 0.95, y));
          vec3 sd = normalize(vec3(-0.42, 0.165, -0.89));
          float s = max(dot(d, sd), 0.0);
          c += vec3(1.0,0.62,0.30) * pow(s, 16.0) * 0.55;
          c += vec3(1.0,0.85,0.62) * pow(s, 160.0) * 1.6;
          gl_FragColor = vec4(c, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    });
    const sky = new T3.Mesh(new T3.SphereGeometry(320, 32, 20), skyMat);
    sky.frustumCulled = false;
    scene.add(sky);
  }

  /* ---------------------------------------------------------------- water */
  const seaU = { uT: { value: 0 } };
  {
    const geo = new T3.PlaneGeometry(320, 240, 110, 84);
    geo.rotateX(-Math.PI / 2);
    const mat = new T3.ShaderMaterial({
      uniforms: seaU,
      vertexShader: `
        uniform float uT; varying vec3 vW;
        void main(){
          vec3 p = position;
          float h = sin(p.x*0.32 + uT*0.9)*0.16 + sin(p.z*0.27 - uT*0.7 + p.x*0.11)*0.12 + sin((p.x+p.z)*0.7 + uT*1.6)*0.05;
          p.y += h;
          vec4 w = modelMatrix * vec4(p, 1.0);
          vW = w.xyz;
          gl_Position = projectionMatrix * viewMatrix * w;
        }`,
      fragmentShader: `
        uniform float uT; varying vec3 vW;
        float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        void main(){
          vec2 p = vW.xz;
          float d = length(p);
          vec3 deep = vec3(0.004, 0.014, 0.036);
          vec3 shallow = vec3(0.014, 0.058, 0.085);
          vec3 col = mix(shallow, deep, smoothstep(10.0, 46.0, d));
          // 황혼 빛이 멀리 물결에 번지는 따뜻한 기운
          col += vec3(0.10, 0.045, 0.035) * smoothstep(22.0, 60.0, d) * (0.55 + 0.45 * sin(p.x * 0.11 + uT * 0.4));
          float w1 = sin(p.x*1.55 + sin(p.y*1.05 + uT*0.8)*1.5 + uT*0.9);
          float w2 = sin(p.y*1.25 + sin(p.x*0.9 - uT*0.6)*1.4 - uT*0.7);
          float c = pow(clamp(w1*w2*0.5 + 0.5, 0.0, 1.0), 10.0);
          col += vec3(0.05, 0.12, 0.14) * c * 0.5;
          vec2 g = floor(p * 3.1);
          float tw = step(0.988, hash(g) * (0.55 + 0.45*sin(uT*2.0 + hash(g + 7.3)*40.0)));
          col += vec3(0.9, 0.72, 0.48) * tw * 0.7 * smoothstep(30.0, 8.0, d);
          float wob = 0.07 * sin(uT*1.3 + p.x*1.9 + p.y*1.6) + 0.04 * sin(uT*2.1 - p.x*2.7);
          vec2 b = abs(p) - vec2(5.85 + wob);
          float sd = length(max(b, 0.0)) + min(max(b.x, b.y), 0.0);
          float foam = smoothstep(0.42, 0.0, abs(sd - 0.26)) * (0.45 + 0.2 * sin(uT*2.3 + p.x*3.0));
          col = mix(col, vec3(0.30, 0.36, 0.38), foam * 0.5);
          vec2 sd2 = normalize(vec2(-0.36, -0.93));
          float sunW = pow(max(dot(normalize(p + vec2(0.0, 12.0)), sd2), 0.0), 8.0);
          col += vec3(0.30, 0.14, 0.05) * sunW * smoothstep(14.0, 50.0, d);
          float far = smoothstep(30.0, 90.0, d);
          col = mix(col, vec3(0.075, 0.062, 0.145), far * 0.95);
          gl_FragColor = vec4(col, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    });
    const sea = new T3.Mesh(geo, mat);
    sea.position.set(0, WATER_Y, -6);
    sea.frustumCulled = false;
    scene.add(sea);
  }

  /* ---------------------------------------------------------------- mountains */
  function makeRidge({ width, z, maxH, seed, freq, bot, top }) {
    const cols = 130;
    const pos = [], col = [], idx = [];
    const cBot = new T3.Color(bot), cTop = new T3.Color(top);
    const heightAt = (x) => {
      const u = (x / width) * Math.PI * 2 * freq + seed;
      let h = 0.5 + 0.5 * Math.sin(u);
      h *= 0.55 + 0.45 * Math.sin(u * 2.17 + seed * 1.3);
      h += 0.2 * Math.sin(u * 5.3 + seed * 2.1) + 0.08 * Math.sin(u * 11.7 + seed * 3.7);
      const edge = Math.max(0, 1 - Math.pow(Math.min(1, Math.abs(x) / (width * 0.5)), 3.2));
      return Math.max(0.1, (0.28 + 0.72 * Math.abs(h)) * maxH * edge);
    };
    for (let i = 0; i <= cols; i++) {
      const x = -width / 2 + (i / cols) * width;
      const h = heightAt(x);
      pos.push(x, -3, z, x, h * 0.5, z, x, h, z);
      col.push(cBot.r, cBot.g, cBot.b, (cBot.r + cTop.r) / 2, (cBot.g + cTop.g) / 2, (cBot.b + cTop.b) / 2, cTop.r, cTop.g, cTop.b);
    }
    for (let i = 0; i < cols; i++) {
      const a = i * 3, b = (i + 1) * 3;
      for (let r = 0; r < 2; r++) idx.push(a + r, b + r, b + r + 1, a + r, b + r + 1, a + r + 1);
    }
    const geo = new T3.BufferGeometry();
    geo.setAttribute('position', new T3.Float32BufferAttribute(pos, 3));
    geo.setAttribute('color', new T3.Float32BufferAttribute(col, 3));
    geo.setIndex(idx);
    return new T3.Mesh(geo, new T3.MeshBasicMaterial({ vertexColors: true, side: T3.DoubleSide, fog: true }));
  }
  scene.add(makeRidge({ width: 430, z: -52, maxH: 2.9, seed: 2.2, freq: 2.4, bot: '#3a3f78', top: '#8d86c4' }));
  scene.add(makeRidge({ width: 340, z: -40, maxH: 3.8, seed: 4.1, freq: 3.2, bot: '#262c5e', top: '#5f6299' }));
  scene.add(makeRidge({ width: 260, z: -28, maxH: 4.9, seed: 1.3, freq: 4.2, bot: '#161e3e', top: '#3f4c7a' }));

  // 해(황혼의 해)
  {
    const sunTex = makeTex(256, 256, (x, w) => {
      const g = x.createRadialGradient(w / 2, w / 2, 8, w / 2, w / 2, w / 2);
      g.addColorStop(0, 'rgba(255,240,205,1)');
      g.addColorStop(0.22, 'rgba(255,214,150,0.95)');
      g.addColorStop(0.4, 'rgba(255,170,100,0.4)');
      g.addColorStop(1, 'rgba(255,140,80,0)');
      x.fillStyle = g; x.fillRect(0, 0, w, w);
      x.beginPath(); x.arc(w / 2, w / 2, 42, 0, 7); x.fillStyle = '#fff3d6'; x.fill();
    }, { redraw: false });
    const sp = new T3.Sprite(new T3.SpriteMaterial({ map: sunTex, transparent: true, depthWrite: false, fog: false, toneMapped: false }));
    sp.position.set(-0.38 * 120, 0.035 * 120, -0.92 * 120);
    sp.scale.setScalar(78);
    scene.add(sp);
  }

  /* ---------------------------------------------------------------- glow / beam helpers */
  const glowCache = new Map();
  function glowTex(color) {
    if (glowCache.has(color)) return glowCache.get(color);
    const t = makeTex(128, 128, (x, w) => {
      const g = x.createRadialGradient(w / 2, w / 2, 2, w / 2, w / 2, w / 2);
      g.addColorStop(0, 'rgba(255,255,255,1)');
      g.addColorStop(0.25, hexA(color, 0.55));
      g.addColorStop(1, hexA(color, 0));
      x.fillStyle = g; x.fillRect(0, 0, w, w);
    }, { redraw: false });
    glowCache.set(color, t);
    return t;
  }
  function glowSprite(color, scale) {
    const m = new T3.Sprite(new T3.SpriteMaterial({ map: glowTex(color), transparent: true, depthWrite: false, blending: T3.AdditiveBlending, toneMapped: false }));
    m.scale.setScalar(scale);
    return m;
  }
  const beamTex = makeTex(32, 128, (x, w, h) => {
    const g = x.createLinearGradient(0, h, 0, 0);
    g.addColorStop(0, 'rgba(255,255,255,0.95)');
    g.addColorStop(0.35, 'rgba(255,255,255,0.34)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    x.fillStyle = g; x.fillRect(0, 0, w, h);
  }, { redraw: false });
  function makeBeam(color, rTop, rBot, h, opacity) {
    const mat = new T3.MeshBasicMaterial({ map: beamTex, color, transparent: true, opacity, blending: T3.AdditiveBlending, depthWrite: false, side: T3.DoubleSide, toneMapped: false });
    const m = new T3.Mesh(new T3.CylinderGeometry(rTop, rBot, h, 20, 1, true), mat);
    m.position.y = h / 2;
    return m;
  }

  // 지는 해의 잔광 (수평선 너머 왼쪽 뒤)
  {
    const glow = glowSprite('#ff9a5a', 46);
    glow.position.set(-24, 0.4, -56);
    glow.material.opacity = 0.55;
    scene.add(glow);
  }
  const std = o => new T3.MeshStandardMaterial(o);
  const emis = (color, intensity = 0.6, o = {}) => std({ color, emissive: color, emissiveIntensity: intensity, roughness: 0.5, ...o });

  /* ================================================================ floatGroup: 판 위의 모든 것 */
  const floatGroup = new T3.Group();
  scene.add(floatGroup);

  /* ---------------------------------------------------------------- board */
  const pearl = makeCanvas(256, 256, (x) => {
    x.fillStyle = '#fcf5dc'; x.fillRect(0, 0, 256, 256);
    x.globalAlpha = 0.33;
    for (let i = 0; i < 900; i++) {
      const a = rnd(256), b = rnd(256), r = rnd(8, 26);
      x.fillStyle = `hsl(${[165, 185, 205, 318, 48, 280][i % 6] + rnd(20)} ${rnd(60, 95)}% ${rnd(68, 90)}%)`;
      x.beginPath(); x.moveTo(a, b); x.lineTo(a + r, b + rnd(r)); x.lineTo(a + rnd(r), b + r); x.fill();
    }
  });

  const boardTex = makeTex(2048, 2048, (x, w) => {
    const B2 = BOARD_HALF * 2;
    const X = v => (v / B2 + 0.5) * w;
    const Y = v => (v / B2 + 0.5) * w;
    const P = x.createPattern(pearl, 'repeat');
    // 칠기 바탕
    const g = x.createRadialGradient(w / 2, w / 2, 120, w / 2, w / 2, w * 0.72);
    g.addColorStop(0, '#8a1a12'); g.addColorStop(1, '#360605');
    x.fillStyle = g; x.fillRect(0, 0, w, w);
    // 나전 테두리
    x.strokeStyle = P; x.fillStyle = P;
    x.lineWidth = 13; x.strokeRect(20, 20, w - 40, w - 40);
    x.lineWidth = 4; x.strokeRect(44, 44, w - 88, w - 88);
    // 구갑 무늬
    const hex = (a, b, r) => { x.beginPath(); for (let i = 0; i < 6; i++) x.lineTo(a + r * Math.cos(i * Math.PI / 3), b + r * Math.sin(i * Math.PI / 3)); x.closePath(); };
    for (let i = 0; i < 40; i++) {
      const a = 70 + i * (w - 140) / 39;
      for (const [p, q] of [[a, 70], [a, w - 70], [70, a], [w - 70, a]]) {
        hex(p, q, 19); x.lineWidth = 4; x.stroke(); hex(p, q, 8); x.fill();
      }
    }
    // 모란꽃·덩굴·학 장식
    const flower = (a, b, r) => {
      for (let k = 3; k > 0; k--) for (let i = 0; i < 8; i++) {
        const q = i * Math.PI / 4 + k * 0.4, R = r * k / 3;
        x.beginPath(); x.ellipse(a + Math.cos(q) * R * 0.55, b + Math.sin(q) * R * 0.55, R * 0.46, R * 0.3, q, 0, 7);
        x.fillStyle = k % 2 ? P : '#7a2014'; x.fill(); x.lineWidth = 3; x.strokeStyle = k % 2 ? '#4a120c' : P; x.stroke();
      }
      x.fillStyle = '#f0bf4c'; x.beginPath(); x.arc(a, b, r * 0.13, 0, 7); x.fill();
    };
    const corner = w * 0.5 + 2.72 * (w / B2);
    for (const [a, b] of [[corner, corner], [w - corner, corner], [w - corner, w - corner], [corner, w - corner]]) flower(a, b, 74);
    // 꽃잎 덩굴 (모서리에서 중앙 쪽)
    const vine = (cx, cy, dirX, dirY) => {
      x.save(); x.translate(cx, cy); x.scale(dirX, dirY);
      x.strokeStyle = P; x.lineCap = 'round'; x.lineWidth = 6;
      x.beginPath(); x.moveTo(0, 0); x.bezierCurveTo(110, -40, 170, 110, 290, 70); x.stroke();
      for (const [p, q, o] of [[120, 30, 0.7], [190, 100, -0.5], [250, 60, 0.4]]) {
        x.save(); x.translate(p, q); x.rotate(o); x.beginPath(); x.ellipse(0, 0, 30, 11, 0, 0, 7); x.fill(); x.restore();
      }
      x.restore();
    };
    vine(70, 70, 1, 1); vine(w - 70, 70, -1, 1); vine(w - 70, w - 70, -1, -1); vine(70, w - 70, 1, -1);
    // 말길 (외곽 한 바퀴 + 지름길)
    const L = (a, b, main) => {
      const ax = X(NODES[a].x), ay = Y(NODES[a].z), bx = X(NODES[b].x), by = Y(NODES[b].z);
      x.lineCap = 'butt';
      x.beginPath(); x.moveTo(ax, ay); x.lineTo(bx, by);
      x.strokeStyle = '#1b0605'; x.lineWidth = main ? 40 : 30; x.stroke();
      x.strokeStyle = '#f0bf4c'; x.lineWidth = main ? 22 : 16; x.stroke();
      x.strokeStyle = P; x.lineWidth = main ? 14 : 10; x.stroke();
    };
    for (let i = 0; i < 20; i++) L(i, (i + 1) % 20, true);
    L(5, 21, false); L(21, 22, false); L(22, 20, false); L(20, 23, false); L(23, 24, false); L(24, 15, false);
    L(10, 25, false); L(25, 26, false); L(26, 20, false); L(20, 27, false); L(27, 28, false); L(28, 0, false);
    // 진행 방향 화살
    const ar = (a, b) => {
      const mx = X((NODES[a].x + NODES[b].x) / 2), my = Y((NODES[a].z + NODES[b].z) / 2);
      const ang = Math.atan2(NODES[b].z - NODES[a].z, NODES[b].x - NODES[a].x);
      x.save(); x.translate(mx, my); x.rotate(ang);
      x.fillStyle = '#e2402a'; x.strokeStyle = '#fff3d0'; x.lineWidth = 5;
      x.beginPath(); x.moveTo(22, 0); x.lineTo(-13, 20); x.lineTo(-5, 0); x.lineTo(-13, -20); x.closePath(); x.stroke(); x.fill();
      x.restore();
    };
    for (const [a, b] of [[0, 1], [2, 3], [4, 5], [7, 8], [11, 12], [13, 14], [17, 18], [6, 7], [12, 13], [18, 19], [21, 22], [26, 20], [27, 28], [24, 15], [28, 0], [19, 0]]) ar(a, b);
    // 가운데 원형 나전 문양
    x.save(); x.translate(X(0), Y(0));
    x.beginPath(); x.arc(0, 0, 150, 0, 7); x.lineWidth = 10; x.strokeStyle = P; x.stroke();
    x.beginPath(); x.arc(0, 0, 118, 0, 7); x.lineWidth = 4; x.stroke();
    x.restore();
  });

  {
    const lac = std({ color: '#4a100a', roughness: 0.2, metalness: 0.18, envMapIntensity: 0.7 });
    const topMat = new T3.MeshPhysicalMaterial({ map: boardTex, roughness: 0.58, metalness: 0.04, clearcoat: 0.18, clearcoatRoughness: 0.36, envMapIntensity: 0.32 });
    const gold = std({ color: '#d49a2e', metalness: 0.95, roughness: 0.32, envMapIntensity: 1.0 });
    const goldDark = std({ color: '#9c6c1c', metalness: 0.9, roughness: 0.4, envMapIntensity: 0.8 });
    const addBox = (w, h, d, y, mat, cast = true) => {
      const m = new T3.Mesh(new T3.BoxGeometry(w, h, d), mat);
      m.position.y = y; m.castShadow = cast; m.receiveShadow = true; floatGroup.add(m); return m;
    };
    // 1) 윷판 상판 (나전 칠기)
    addBox(10.4, 0.34, 10.4, 0.17, [lac, lac, topMat, lac, lac, lac]);
    // 2) 상판 위를 두른 금테 난간 (살짝 솟은 테두리로 깊이감)
    for (const sgn of [-1, 1]) {
      addBox(10.32, 0.06, 0.1, 0.358, gold, false).position.z = sgn * 5.13;
      addBox(0.1, 0.06, 10.32, 0.358, gold, false).position.x = sgn * 5.13;
      addBox(9.2, 0.035, 0.035, 0.372, goldDark, false).position.z = sgn * 4.93;
      addBox(0.035, 0.035, 9.2, 0.372, goldDark, false).position.x = sgn * 4.93;
    }
    // 3) 네 모서리 금장 기둥 (등불 알)
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      const px = sx * 4.98, pz = sz * 4.98;
      const foot = new T3.Mesh(new T3.CylinderGeometry(0.15, 0.18, 0.08, 12), gold); foot.position.set(px, 0.38, pz); foot.castShadow = true; floatGroup.add(foot);
      const col = new T3.Mesh(new T3.CylinderGeometry(0.075, 0.1, 0.24, 12), lac); col.position.set(px, 0.53, pz); col.castShadow = true; floatGroup.add(col);
      const cap = new T3.Mesh(new T3.CylinderGeometry(0.13, 0.09, 0.06, 12), gold); cap.position.set(px, 0.67, pz); cap.castShadow = true; floatGroup.add(cap);
      const orb = new T3.Mesh(new T3.SphereGeometry(0.085, 14, 10), emis('#ffcf6a', 1.1, { roughness: 0.3, metalness: 0.3 })); orb.position.set(px, 0.78, pz); floatGroup.add(orb);
      const halo = glowSprite('#ffc766', 0.85); halo.position.set(px, 0.78, pz); halo.material.opacity = 0.42; floatGroup.add(halo);
    }
    // 4) 단청 받침대 — 좁은 턱과 어두운 홈으로 층을 나눈 대좌
    const dan = makeTex(512, 128, (x) => {
      x.fillStyle = '#0f7a72'; x.fillRect(0, 0, 512, 128);
      for (let i = 0; i < 4; i++) {
        const a = i * 128 + 64;
        for (const [r, c] of [[58, '#f7f1e1'], [52, '#e2402a'], [40, '#f0bf4c'], [33, '#1f5fb8'], [21, '#f7f1e1'], [14, '#e2402a']]) {
          x.fillStyle = c; x.beginPath(); x.arc(a, 76, r, Math.PI, 0); x.fill();
        }
        x.fillStyle = '#f7f1e1'; x.beginPath(); x.arc(a + 64, 40, 9, 0, 7); x.fill();
      }
      x.fillStyle = '#8f1f12'; x.fillRect(0, 76, 512, 52);
      x.fillStyle = '#f0bf4c'; x.fillRect(0, 74, 512, 7); x.fillRect(0, 0, 512, 6);
    }, { repeat: true, redraw: false });
    dan.repeat.set(6, 1);
    const ds = std({ map: dan, roughness: 0.55 });
    const dt = std({ color: '#0a6c7c', roughness: 0.65, envMapIntensity: 0.5 });
    // 상판 밑 금테 턱
    addBox(10.64, 0.075, 10.64, -0.04, gold, false);
    // 단청 띠 (둘레)
    addBox(11.02, 0.42, 11.02, -0.285, [ds, ds, dt, dt, ds, ds]);
    // 단청 띠 아래 가는 금실
    addBox(11.06, 0.035, 11.06, -0.51, gold, false);
    // 맨 아래 받침 굽 (어두운 옻 — 그림자로 떠 보이게)
    addBox(11.18, 0.5, 11.18, -0.775, std({ color: '#2a0907', roughness: 0.3, metalness: 0.18 }));
    addBox(11.24, 0.04, 11.24, -0.56, goldDark, false);
    addBox(11.24, 0.04, 11.24, -0.985, goldDark, false);
    // 물결에 비치는 부드러운 받침 그림자
    const shadow = makeTex(256, 256, (ctx) => {
      ctx.shadowColor = '#000'; ctx.shadowBlur = 18; ctx.shadowOffsetX = 300;
      ctx.fillRect(-276, 24, 208, 208);
    }, { redraw: false });
    const under = new T3.Mesh(new T3.PlaneGeometry(13.6, 13.6), new T3.MeshBasicMaterial({ map: shadow, color: '#020c14', transparent: true, opacity: 0.5, depthWrite: false }));
    under.rotation.x = -Math.PI / 2; under.position.y = -1.08; floatGroup.add(under);
  }

  /* ---------------------------------------------------------------- nodes (29칸) */
  const nodeGroup = new T3.Group();
  floatGroup.add(nodeGroup);
  const pearlPlain = makeTex(128, 128, (x, w) => {
    const enamel = x.createRadialGradient(w * 0.38, w * 0.32, 0, w / 2, w / 2, w / 2);
    enamel.addColorStop(0, '#fffdf5'); enamel.addColorStop(0.7, '#f7efd9'); enamel.addColorStop(1, '#bc9350');
    x.fillStyle = enamel; x.fillRect(0, 0, w, w);
    x.globalAlpha = 0.25;
    x.fillStyle = x.createPattern(pearl, 'repeat'); x.fillRect(0, 0, w, w);
    x.globalAlpha = 1;
    x.lineWidth = 10; x.strokeStyle = '#caa24a'; x.beginPath(); x.arc(w / 2, w / 2, w / 2 - 9, 0, 7); x.stroke();
  });
  const nodeGold = std({ color: '#e0a63a', metalness: 0.95, roughness: 0.3, envMapIntensity: 0.9 });
  {
    const bigGeo = new T3.CylinderGeometry(0.56, 0.6, 0.14, 36);
    const smallGeo = new T3.CylinderGeometry(0.37, 0.4, 0.1, 26);
    for (const n of NODES) {
      const big = n.kind === 'start' || n.kind === 'corner' || n.kind === 'center';
      let topTex;
      if (big) {
        topTex = makeTex(256, 256, (x, w) => {
          const isStart = n.id === 0;
          x.fillStyle = isStart ? '#b5281c' : n.kind === 'center' ? '#136a68' : '#175f6a';
          x.fillRect(0, 0, w, w);
          x.lineWidth = 12; x.strokeStyle = '#f0bf4c'; x.beginPath(); x.arc(w / 2, w / 2, w / 2 - 12, 0, 7); x.stroke();
          x.lineWidth = 4; x.strokeStyle = 'rgba(247,241,225,0.55)'; x.beginPath(); x.arc(w / 2, w / 2, w / 2 - 30, 0, 7); x.stroke();
          x.fillStyle = '#fff8e4';
          const label = n.label || '';
          x.font = `${label.length > 2 ? 62 : label.length > 1 ? 84 : 112}px "Do Hyeon", "Noto Sans CJK KR", sans-serif`;
          x.textAlign = 'center'; x.textBaseline = 'middle';
          x.fillText(label, w / 2, w / 2 + 8);
        });
      } else {
        topTex = pearlPlain;
      }
      const topMat = std({ map: topTex, roughness: 0.35, metalness: 0.05, envMapIntensity: 0.6 });
      const mesh = new T3.Mesh(big ? bigGeo : smallGeo, [nodeGold, topMat, nodeGold]);
      const yTop = TOP;
      mesh.position.set(n.x, yTop - (big ? 0.07 : 0.05), n.z);
      mesh.rotation.y = big ? Math.PI / 2 : n.id * 0.7;
      mesh.castShadow = true; mesh.receiveShadow = true;
      mesh.userData.pick = { kind: 'node', nodeId: n.id };
      nodeGroup.add(mesh);
    }
  }
  let specialByNode = new Set();
  function isSpecialNode(id) { return specialByNode.has(Number(id)); }

  /* ---------------------------------------------------------------- mat (던지기 멍석) */
  const matGroup = new T3.Group();
  matGroup.position.set(0, MAT_Y, MAT_Z);
  floatGroup.add(matGroup);
  {
    const matTex = makeTex(1024, 1024, (x) => {
      x.fillStyle = '#d9a95a'; x.fillRect(0, 0, 1024, 1024);
      for (let r = 10; r < 512; r += 13) {
        x.strokeStyle = r % 39 < 13 ? '#a8702c' : '#f0cd86'; x.lineWidth = 5;
        x.setLineDash([16, 7]); x.beginPath(); x.arc(512, 512, r, 0, 7); x.stroke();
      }
      x.setLineDash([]);
      for (const [r, c, l] of [[488, '#c92f1c', 26], [456, '#1f5fb8', 14], [300, '#c92f1c', 10], [160, '#1f5fb8', 8]]) {
        x.strokeStyle = c; x.lineWidth = l; x.beginPath(); x.arc(512, 512, r, 0, 7); x.stroke();
      }
    }, { redraw: false });
    const side = std({ color: '#a8702c', roughness: 0.9 });
    const top = std({ map: matTex, roughness: 0.92 });
    const mat = new T3.Mesh(new T3.CylinderGeometry(MAT_R, MAT_R, 0.14, 64), [side, top, side]);
    mat.position.y = -0.07; mat.receiveShadow = true; mat.castShadow = true;
    matGroup.add(mat);
    // 멍석 밑의 등불 고리
    const rim = new T3.Mesh(new T3.TorusGeometry(MAT_R + 0.06, 0.055, 8, 64), emis('#ffb347', 0.6, { roughness: 0.45 }));
    rim.rotation.x = Math.PI / 2; rim.position.y = -0.1; matGroup.add(rim);
    const rimTop = new T3.Mesh(new T3.TorusGeometry(MAT_R + 0.02, 0.035, 8, 64), std({ color: '#a8702c', roughness: 0.8 }));
    rimTop.rotation.x = Math.PI / 2; rimTop.position.y = -0.02; matGroup.add(rimTop);
    const glow = glowSprite('#ffc46b', 6.4); glow.position.y = 0.02; glow.material.opacity = 0.16; matGroup.add(glow);
  }

  /* ---------------------------------------------------------------- goal gate (완주문) */
  {
    const gate = new T3.Group();
    gate.position.set(GOAL_POS[0], GOAL_POS[1], GOAL_POS[2]);
    const ring = new T3.Mesh(new T3.TorusGeometry(0.72, 0.07, 10, 48), emis('#ffd34d', 0.75, { metalness: 0.45, roughness: 0.35, envMapIntensity: 0.4 }));
    gate.add(ring);
    const ring2 = new T3.Mesh(new T3.TorusGeometry(0.9, 0.025, 8, 48), emis('#fff0b0', 0.7, { roughness: 0.4 }));
    gate.add(ring2);
    for (const s of [-1, 1]) {
      const pillar = new T3.Mesh(new T3.CylinderGeometry(0.07, 0.09, 1.6, 10), std({ color: '#8a1a12', roughness: 0.4, metalness: 0.2 }));
      pillar.position.set(s * 0.95, -0.35, 0); gate.add(pillar);
      const cap = new T3.Mesh(new T3.ConeGeometry(0.14, 0.25, 6), emis('#ffd34d', 0.6, { metalness: 0.8, roughness: 0.35 }));
      cap.position.set(s * 0.95, 0.55, 0); gate.add(cap);
    }
    const glow = glowSprite('#ffd257', 2.6); glow.position.y = 0.0; glow.material.opacity = 0.35; gate.add(glow);
    // 구름 받침
    const cloudMat = std({ color: '#d8d2c4', roughness: 0.9, emissive: '#3b3222', emissiveIntensity: 0.3 });
    for (const [dx, s] of [[-0.75, 0.34], [0.75, 0.34], [0, 0.42], [-0.35, 0.26], [0.35, 0.26]]) {
      const c = new T3.Mesh(new T3.SphereGeometry(s, 12, 10), cloudMat);
      c.position.set(dx, -1.02, 0); c.scale.y = 0.55; gate.add(c);
    }
    floatGroup.add(gate);
    gate.userData.gateRing = ring;
  }

  /* ---------------------------------------------------------------- docks (대기석) */
  const dockGroups = [];
  {
    const woodTop = makeTex(256, 256, (x, w) => {
      x.fillStyle = '#8a5a2f'; x.fillRect(0, 0, w, w);
      for (let i = 0; i < 9; i++) { x.fillStyle = i % 2 ? '#96653a' : '#7d5028'; x.fillRect(0, i * 29, w, 26); }
      x.strokeStyle = 'rgba(240,191,76,0.55)'; x.lineWidth = 8; x.beginPath(); x.arc(w / 2, w / 2, w / 2 - 10, 0, 7); x.stroke();
    }, { redraw: false });
    const topMat = std({ map: woodTop, roughness: 0.8 });
    const sideMat = std({ color: '#5d3a1c', roughness: 0.9 });
    for (let i = 0; i < 4; i++) {
      const preset = TEAM_PRESETS[i];
      const g = new T3.Group();
      g.position.set(DOCK_POS[i][0], 0, DOCK_POS[i][1]);
      const pad = new T3.Mesh(new T3.CylinderGeometry(0.98, 0.9, 0.4, 40), [sideMat, topMat, sideMat]);
      pad.position.y = DOCK_TOP - 0.2; pad.castShadow = true; pad.receiveShadow = true; g.add(pad);
      const rim = new T3.Mesh(new T3.TorusGeometry(0.99, 0.045, 8, 48), emis(preset.color, 0.7, { roughness: 0.4, metalness: 0.3 }));
      rim.rotation.x = Math.PI / 2; rim.position.y = DOCK_TOP + 0.01; g.add(rim);
      // 팀 깃발
      const pole = new T3.Mesh(new T3.CylinderGeometry(0.025, 0.03, 1.5, 8), std({ color: '#e8d9a0', roughness: 0.6 }));
      pole.position.set(i % 2 ? -0.78 : 0.78, 0.7, -0.72); g.add(pole);
      const flagMat = std({ color: preset.color, emissive: preset.color, emissiveIntensity: 0.45, roughness: 0.7, side: T3.DoubleSide });
      const flag = new T3.Mesh(new T3.PlaneGeometry(0.52, 0.32, 6, 2), flagMat);
      flag.position.set((i % 2 ? -0.52 : 0.52), 1.28, -0.72); flag.rotation.y = 0.25; g.add(flag);
      const glow = glowSprite(preset.light, 2.6); glow.position.y = 0.3; glow.material.opacity = 0.2; g.add(glow);
      floatGroup.add(g);
      dockGroups.push({ g, flag, glow, rim });
    }
  }

  /* ================================================================ special landmarks */
  function buildGyeongcheon(def) {
    const g = new T3.Group();
    const R = 0.58;
    const water = new T3.Mesh(new T3.CylinderGeometry(R, R * 1.05, 0.09, 40), emis('#1b8fb0', 0.38, { roughness: 0.25, metalness: 0.1 }));
    water.position.y = 0.045; water.receiveShadow = true; g.add(water);
    const sand = new T3.Mesh(new T3.CylinderGeometry(0.32, 0.37, 0.05, 28), std({ color: '#ecd59b', roughness: 0.92 }));
    sand.position.y = 0.115; sand.receiveShadow = true; g.add(sand);
    const trunkMat = std({ color: '#8a5a2b', roughness: 0.8 });
    const leafMat = emis('#2fae72', 0.45, { roughness: 0.6 });
    const palm = (ang, sc) => {
      const p = new T3.Group();
      const tr = new T3.Mesh(new T3.CylinderGeometry(0.018, 0.032, 0.34, 8), trunkMat);
      tr.position.y = 0.17; tr.rotation.z = 0.2; p.add(tr);
      for (let i = 0; i < 5; i++) {
        const a = (i / 5) * Math.PI * 2;
        const l = new T3.Mesh(new T3.ConeGeometry(0.05, 0.27, 6), leafMat);
        l.scale.set(1, 1, 0.35);
        l.position.set(0.1 * Math.cos(a), 0.33, 0.1 * Math.sin(a));
        l.rotation.z = -Math.cos(a) * 1.25; l.rotation.x = Math.sin(a) * 1.25;
        p.add(l);
      }
      p.position.set(Math.cos(ang) * 0.43, 0.13, Math.sin(ang) * 0.43);
      p.scale.setScalar(sc);
      return p;
    };
    g.add(palm(0.55, 1), palm(2.5, 0.8));
    const rock = new T3.Mesh(new T3.DodecahedronGeometry(0.07, 0), std({ color: '#8d8f93', roughness: 0.9, flatShading: true }));
    rock.position.set(Math.cos(3.9) * 0.45, 0.15, Math.sin(3.9) * 0.45); rock.castShadow = true; g.add(rock);
    const ringMat = op => new T3.MeshBasicMaterial({ color: def.accent, transparent: true, opacity: op, blending: T3.AdditiveBlending, depthWrite: false, side: T3.DoubleSide, toneMapped: false });
    const ring1 = new T3.Mesh(new T3.RingGeometry(0.55, 0.67, 48), ringMat(0.5)); ring1.rotation.x = -Math.PI / 2; ring1.position.y = 0.105; g.add(ring1);
    const ring2 = new T3.Mesh(new T3.RingGeometry(0.69, 0.75, 48), ringMat(0.32)); ring2.rotation.x = -Math.PI / 2; ring2.position.y = 0.098; g.add(ring2);
    const beam = makeBeam(def.accent, 0.14, 0.3, 1.5, 0.13); g.add(beam);
    const aura = glowSprite(def.accent, 1.25); aura.position.y = 0.35; aura.material.opacity = 0.38; g.add(aura);
    return {
      group: g, pulse: 0, emitT: 0,
      fire() { this.pulse = 1; },
      update(t, dt) {
        this.pulse = Math.max(0, this.pulse - dt * 0.9);
        const p = this.pulse;
        ring1.scale.setScalar(1 + 0.05 * Math.sin(t * 2.0) + p * 0.35);
        ring1.material.opacity = 0.42 + 0.14 * Math.sin(t * 2.3 + 1) + p * 0.5;
        ring2.rotation.z = t * 0.5;
        ring2.scale.setScalar(1 + 0.08 * Math.sin(t * 1.4 + 0.6) + p * 0.5);
        ring2.material.opacity = 0.28 + 0.12 * Math.sin(t * 1.7) + p * 0.4;
        beam.material.opacity = 0.11 + 0.04 * Math.sin(t * 2.6) + p * 0.5;
        aura.material.opacity = 0.32 + 0.08 * Math.sin(t * 2.1) + p * 0.5;
        aura.scale.setScalar(1.2 + 0.06 * Math.sin(t * 1.7) + p * 0.7);
        this.emitT += dt;
        if (this.emitT > 0.5 && !calm) { this.emitT = 0; dust([g.position.x + rnd(-0.4, 0.4), g.position.y + 0.2, g.position.z + rnd(-0.4, 0.4)], 1, [def.accent, '#bff0ff', '#ffffff'], 1.1, { up: 0.9, grav: -0.8, drag: 0.8, lifeMin: 0.8, lifeMax: 1.4, size: 0.8 }); }
      },
    };
  }

  function buildHeaven(def) {
    const g = new T3.Group();
    const R = 0.58;
    const goldMat = std({ color: '#c78c1c', metalness: 0.9, roughness: 0.28, emissive: '#6b3e00', emissiveIntensity: 0.35 });
    const tile = new T3.Mesh(new T3.CylinderGeometry(R, R * 1.05, 0.09, 40), goldMat);
    tile.position.y = 0.045; tile.receiveShadow = true; tile.castShadow = true; g.add(tile);
    const sunDisc = new T3.Mesh(new T3.CylinderGeometry(0.31, 0.33, 0.03, 32), emis('#ffd34d', 0.85, { roughness: 0.3, metalness: 0.4 }));
    sunDisc.position.y = 0.105; g.add(sunDisc);
    const caps = [];
    for (let i = 0; i < 4; i++) {
      const a = Math.PI / 4 + i * Math.PI / 2;
      const post = new T3.Mesh(new T3.CylinderGeometry(0.028, 0.036, 0.26, 8), goldMat);
      post.position.set(Math.cos(a) * 0.46, 0.22, Math.sin(a) * 0.46); post.castShadow = true; g.add(post);
      const cap = new T3.Mesh(new T3.SphereGeometry(0.045, 10, 8), emis('#ffe27a', 0.9));
      cap.position.set(Math.cos(a) * 0.46, 0.37, Math.sin(a) * 0.46); g.add(cap); caps.push(cap);
    }
    const halo = new T3.Mesh(new T3.TorusGeometry(0.52, 0.028, 8, 48), emis('#ffd54a', 1.1, { roughness: 0.3, metalness: 0.5 }));
    halo.rotation.x = Math.PI / 2; halo.position.y = 0.5; g.add(halo);
    const orbs = [];
    for (let i = 0; i < 4; i++) {
      const o = new T3.Mesh(new T3.OctahedronGeometry(0.055), emis('#ffe27a', 0.9, { roughness: 0.3, metalness: 0.6 }));
      g.add(o); orbs.push(o);
    }
    const beam = makeBeam('#ffcf5a', 0.3, 0.16, 2.1, 0.2); g.add(beam);
    const beam2 = makeBeam('#fff0b0', 0.12, 0.08, 2.4, 0.3); g.add(beam2);
    const aura = glowSprite('#ffd257', 1.7); aura.position.y = 0.45; aura.material.opacity = 0.42; g.add(aura);
    return {
      group: g, pulse: 0, emitT: 0,
      fire() { this.pulse = 1; },
      update(t, dt) {
        this.pulse = Math.max(0, this.pulse - dt * 0.8);
        const p = this.pulse;
        halo.position.y = 0.5 + Math.sin(t * 1.8) * 0.06 + p * 0.15;
        halo.rotation.z = t * 0.6;
        halo.scale.setScalar(1 + 0.04 * Math.sin(t * 2.4) + p * 0.3);
        orbs.forEach((o, i) => {
          const a = t * (0.8 + (i % 2) * 0.25) + i * Math.PI / 2;
          const r = 0.62 + 0.04 * Math.sin(t * 2 + i);
          o.position.set(Math.cos(a) * r, 0.52 + Math.sin(t * 2.2 + i * 1.3) * 0.14 + p * 0.2, Math.sin(a) * r);
          o.rotation.y = t * 2 + i; o.rotation.x = t * 1.3;
        });
        caps.forEach((c, i) => c.scale.setScalar(1 + 0.12 * Math.sin(t * 3 + i * 1.5)));
        beam.material.opacity = 0.16 + 0.05 * Math.sin(t * 2.6) + p * 0.5;
        beam2.material.opacity = 0.22 + 0.06 * Math.sin(t * 3.1 + 1) + p * 0.5;
        aura.material.opacity = 0.36 + 0.08 * Math.sin(t * 2.2) + p * 0.5;
        aura.scale.setScalar(1.6 + 0.1 * Math.sin(t * 1.9) + p * 0.8);
        this.emitT += dt;
        if (this.emitT > 0.22 && !calm) { this.emitT = 0; dust([g.position.x + rnd(-0.45, 0.45), g.position.y + 0.3, g.position.z + rnd(-0.45, 0.45)], 1, ['#ffe27a', '#ffd34d', '#fff3c0'], 1.4, { up: 1.6, grav: -1.4, drag: 0.6, lifeMin: 0.8, lifeMax: 1.6, size: 0.85 }); }
      },
    };
  }

  function buildUnderworld(def) {
    const g = new T3.Group();
    const R = 0.58;
    const tile = new T3.Mesh(new T3.CylinderGeometry(R, R * 1.05, 0.09, 40), std({ color: '#1c0e1f', roughness: 0.85, metalness: 0.15, emissive: '#2a0810', emissiveIntensity: 0.45 }));
    tile.position.y = 0.045; tile.receiveShadow = true; g.add(tile);
    const swirlTex = makeTex(256, 256, (x, w) => {
      x.clearRect(0, 0, w, w);
      const cx = w / 2, cy = w / 2;
      for (let arm = 0; arm < 5; arm++) {
        x.beginPath();
        for (let i = 0; i <= 60; i++) {
          const u = i / 60, a = arm * Math.PI * 2 / 5 + u * 4.2, r = u * w * 0.46;
          const px = cx + Math.cos(a) * r, py = cy + Math.sin(a) * r;
          if (i === 0) x.moveTo(px, py); else x.lineTo(px, py);
        }
        x.strokeStyle = arm % 2 ? 'rgba(255,90,60,0.75)' : 'rgba(190,70,255,0.6)';
        x.lineWidth = 13; x.lineCap = 'round'; x.stroke();
      }
      const grad = x.createRadialGradient(cx, cy, 4, cx, cy, w * 0.48);
      grad.addColorStop(0, 'rgba(255,130,80,0.9)');
      grad.addColorStop(0.35, 'rgba(120,20,40,0.4)');
      grad.addColorStop(1, 'rgba(10,0,10,0)');
      x.fillStyle = grad; x.fillRect(0, 0, w, w);
    }, { redraw: false });
    const swirl = new T3.Mesh(new T3.CircleGeometry(0.5, 40), new T3.MeshBasicMaterial({ map: swirlTex, transparent: true, depthWrite: false, toneMapped: false, blending: T3.AdditiveBlending }));
    swirl.rotation.x = -Math.PI / 2; swirl.position.y = 0.1; swirl.material.opacity = 0.9; g.add(swirl);
    const rockMat = std({ color: '#2a1830', roughness: 0.9, flatShading: true });
    for (let i = 0; i < 6; i++) {
      const a = i * Math.PI / 3 + 0.3;
      const rk = new T3.Mesh(new T3.ConeGeometry(0.07, 0.26 + (i % 3) * 0.05, 5), rockMat);
      rk.position.set(Math.cos(a) * 0.47, 0.17, Math.sin(a) * 0.47);
      rk.rotation.z = (i % 2 ? 1 : -1) * 0.22; rk.rotation.y = a; rk.castShadow = true; g.add(rk);
    }
    const ring = new T3.Mesh(new T3.RingGeometry(0.54, 0.66, 40), new T3.MeshBasicMaterial({ color: '#ff5030', transparent: true, opacity: 0.4, side: T3.DoubleSide, blending: T3.AdditiveBlending, depthWrite: false, toneMapped: false }));
    ring.rotation.x = -Math.PI / 2; ring.position.y = 0.105; g.add(ring);
    const beam = makeBeam('#ff3a22', 0.2, 0.3, 1.3, 0.13); g.add(beam);
    const aura = glowSprite('#ff3a22', 1.25); aura.position.y = 0.3; aura.material.opacity = 0.3; g.add(aura);
    return {
      group: g, pulse: 0, emitT: 0,
      fire() { this.pulse = 1; },
      update(t, dt) {
        this.pulse = Math.max(0, this.pulse - dt * 1.1);
        const p = this.pulse;
        swirl.rotation.z = -t * (0.9 + p * 4);
        swirl.scale.setScalar(1 + 0.04 * Math.sin(t * 2.5) + p * 0.25);
        ring.scale.setScalar(1 + 0.04 * Math.sin(t * 2.2) + p * 0.4);
        ring.material.opacity = 0.34 + 0.14 * Math.sin(t * 2.8) + p * 0.5;
        beam.material.opacity = 0.1 + 0.04 * Math.sin(t * 4.0) + p * 0.45;
        aura.material.opacity = 0.24 + 0.06 * Math.sin(t * 5) + p * 0.5;
        aura.scale.setScalar(1.15 + 0.08 * Math.sin(t * 3.7) + p * 0.6);
        this.emitT += dt;
        if (this.emitT > 0.3 && !calm) { this.emitT = 0; dust([g.position.x + rnd(-0.35, 0.35), g.position.y + 0.15, g.position.z + rnd(-0.35, 0.35)], 1, ['#ff5a3c', '#c23aff', '#ff8a5a'], 1.2, { up: 1.2, grav: -0.5, drag: 0.7, lifeMin: 0.6, lifeMax: 1.2, size: 0.8 }); }
      },
    };
  }

  function buildWolmyeong(def) {
    const g = new T3.Group();
    const R = 0.58;
    const tile = new T3.Mesh(new T3.CylinderGeometry(R, R * 1.05, 0.09, 40), std({ color: '#4d5c4c', roughness: 0.85, emissive: '#152a20', emissiveIntensity: 0.35 }));
    tile.position.y = 0.045; tile.receiveShadow = true; g.add(tile);
    const stoneTop = new T3.Mesh(new T3.CylinderGeometry(0.33, 0.36, 0.03, 28), std({ color: '#7d8880', roughness: 0.9 }));
    stoneTop.position.y = 0.105; stoneTop.receiveShadow = true; g.add(stoneTop);
    const rockMat = std({ color: '#9aa3a8', roughness: 0.92, flatShading: true });
    [[0.5, 0.45, 0.13, 0.16], [2.3, 0.46, 0.11, 0.13], [3.6, 0.44, 0.14, 0.12], [5.1, 0.47, 0.1, 0.18]].forEach(([a, r, rad, h], i) => {
      const rock = new T3.Mesh(new T3.IcosahedronGeometry(rad, 0), rockMat);
      rock.position.set(Math.cos(a) * r, 0.13 + h * 0.5, Math.sin(a) * r);
      rock.scale.set(1, (h / rad) * 0.9, 1); rock.rotation.set(i, i * 1.7, i * 0.6);
      rock.castShadow = true; g.add(rock);
    });
    const menhir = new T3.Mesh(new T3.BoxGeometry(0.09, 0.42, 0.13), rockMat);
    menhir.position.set(Math.cos(1.35) * 0.48, 0.32, Math.sin(1.35) * 0.48);
    menhir.rotation.set(0.08, 1.35, -0.06); menhir.castShadow = true; g.add(menhir);
    const wind = new T3.Mesh(new T3.TorusGeometry(0.52, 0.02, 8, 48), emis('#8cf5cf', 1.1, { roughness: 0.4 }));
    wind.position.y = 0.5; g.add(wind);
    const wind2 = new T3.Mesh(new T3.TorusGeometry(0.4, 0.014, 8, 40), emis('#d8ffe9', 0.9, { roughness: 0.4 }));
    g.add(wind2);
    const moonTex = makeTex(128, 128, (x, w) => {
      const cx = w / 2, cy = w / 2;
      const gr = x.createRadialGradient(cx, cy, 4, cx, cy, w / 2);
      gr.addColorStop(0, 'rgba(210,255,235,0.9)'); gr.addColorStop(1, 'rgba(120,255,210,0)');
      x.fillStyle = gr; x.fillRect(0, 0, w, w);
      x.beginPath(); x.arc(cx, cy, 26, 0.6, Math.PI * 2 - 0.6, false);
      x.arc(cx + 12, cy, 22, Math.PI * 2 - 0.95, 0.95, true); x.closePath();
      x.fillStyle = '#f2fff8'; x.fill();
    }, { redraw: false });
    const moon = new T3.Sprite(new T3.SpriteMaterial({ map: moonTex, transparent: true, depthWrite: false, toneMapped: false }));
    moon.scale.setScalar(0.55); moon.position.set(0, 0.88, -0.1); g.add(moon);
    const beam = makeBeam('#8cf5cf', 0.14, 0.3, 1.5, 0.11); g.add(beam);
    const aura = glowSprite('#7be8c0', 1.2); aura.position.y = 0.35; aura.material.opacity = 0.32; g.add(aura);
    return {
      group: g, pulse: 0, emitT: 0,
      fire() { this.pulse = 1; },
      update(t, dt) {
        this.pulse = Math.max(0, this.pulse - dt * 0.85);
        const p = this.pulse;
        wind.rotation.set(Math.PI / 2 + 0.4 * Math.sin(t * 0.9), t * 0.7, 0.25);
        wind.position.y = 0.5 + Math.sin(t * 1.6) * 0.05;
        wind.scale.setScalar(1 + 0.04 * Math.sin(t * 2.2) + p * 0.35);
        wind2.rotation.set(Math.PI / 2.4, -t * 1.1, 0.3 * Math.cos(t));
        wind2.position.y = 0.62 + Math.sin(t * 2.0 + 1) * 0.06;
        wind2.scale.setScalar(1 + p * 0.4);
        moon.position.y = 0.88 + Math.sin(t * 1.3) * 0.05 + p * 0.1;
        beam.material.opacity = 0.09 + 0.03 * Math.sin(t * 2.2) + p * 0.5;
        aura.material.opacity = 0.28 + 0.06 * Math.sin(t * 2.0) + p * 0.5;
        aura.scale.setScalar(1.15 + 0.06 * Math.sin(t * 1.8) + p * 0.6);
        this.emitT += dt;
        if (this.emitT > 0.4 && !calm) { this.emitT = 0; dust([g.position.x + rnd(-0.45, 0.45), g.position.y + 0.25, g.position.z + rnd(-0.45, 0.45)], 1, ['#7be8c0', '#d8ffe9', '#ffffff'], 1.2, { up: 1.4, grav: -1.0, drag: 0.7, lifeMin: 0.8, lifeMax: 1.5, size: 0.8 }); }
      },
    };
  }

  const landmarks = {};
  for (const def of SPECIAL_SPACES) {
    const builder = def.key === 'gyeongcheon' ? buildGyeongcheon : def.key === 'heaven' ? buildHeaven : def.key === 'underworld' ? buildUnderworld : buildWolmyeong;
    const lm = builder(def);
    lm.def = def;
    lm.nodeId = def.defaultNode;
    landmarks[def.key] = lm;
    floatGroup.add(lm.group);
  }

  function setSpecialPositions(positions, animate = true) {
    const set = new Set();
    for (const sp of SPECIAL_SPACES) {
      const key = sp.key;
      const nodeId = positions && positions[key] !== undefined ? Number(positions[key]) : sp.defaultNode;
      const n = NODES[nodeId] || NODES[0];
      const lm = landmarks[key];
      if (!lm || !lm.group) continue;
      lm.nodeId = nodeId;
      lm.group.position.set(n.x, TOP, n.z);
      lm.group.visible = true;
      set.add(nodeId);
      if (animate) {
        lm.group.scale.setScalar(0.7);
        tween(0.32, (k) => { lm.group.scale.setScalar(0.7 + 0.3 * k); }, ease.back);
      } else {
        lm.group.scale.setScalar(1);
      }
    }
    specialByNode = set;
  }

  /* ================================================================ tokens (사신 말) */
  function mergeParts(parts) {
    const P = [], N = [], K = [];
    for (const [g0, color] of parts) {
      const g = g0.index ? g0.toNonIndexed() : g0;
      P.push(...g.attributes.position.array);
      N.push(...g.attributes.normal.array);
      const k = new T3.Color(color);
      for (let i = 0; i < g.attributes.position.count; i++) K.push(k.r, k.g, k.b);
    }
    const r = new T3.BufferGeometry();
    r.setAttribute('position', new T3.Float32BufferAttribute(P, 3));
    r.setAttribute('normal', new T3.Float32BufferAttribute(N, 3));
    r.setAttribute('color', new T3.Float32BufferAttribute(K, 3));
    return r;
  }
  // 조각용 기본 도형 — 사신 말을 공 뭉치가 아닌 또렷한 입체 조각으로 빚는다
  const sp = (r, x, y, z, sx = 1, sy = 1, sz = 1, rx = 0, ry = 0, rz = 0) =>
    new T3.SphereGeometry(r, 14, 12).scale(sx, sy, sz).rotateX(rx).rotateY(ry).rotateZ(rz).translate(x, y, z);
  const cn = (r, h, x, y, z, rx = 0, rz = 0, sz = 1, seg = 12) =>
    new T3.ConeGeometry(r, h, seg).scale(1, 1, sz).rotateX(rx).rotateZ(rz).translate(x, y, z);
  const tube = (pts, r) => new T3.TubeGeometry(new T3.CatmullRomCurve3(pts.map(p => V(...p))), 16, r, 8);
  const lathe = (pts, seg = 24) => new T3.LatheGeometry(pts.map(p => new T3.Vector2(Math.max(0.001, p[0]), p[1])), seg);
  const bx = (w, h, d, x, y, z, rx = 0, ry = 0, rz = 0) =>
    new T3.BoxGeometry(w, h, d).rotateX(rx).rotateY(ry).rotateZ(rz).translate(x, y, z);
  const cyl = (rt, rb, h, x, y, z, seg = 12, rx = 0, rz = 0) =>
    new T3.CylinderGeometry(rt, rb, h, seg).rotateX(rx).rotateZ(rz).translate(x, y, z);
  const ring = (r, t, x, y, z, rx = Math.PI / 2, seg = 28) =>
    new T3.TorusGeometry(r, t, 8, seg).rotateX(rx).translate(x, y, z);
  /** 곡선을 따라 굵기가 변하는 띠(몸통·꼬리·뿔·수염) */
  function taperTube(pathOrPts, r0, r1, opts = {}) {
    const curve = Array.isArray(pathOrPts) ? new T3.CatmullRomCurve3(pathOrPts.map(p => V(p[0], p[1], p[2]))) : pathOrPts;
    const tubular = opts.tubular ?? 20, radial = opts.radial ?? 8;
    const frames = curve.computeFrenetFrames(tubular, false);
    const pos = [], idx = [];
    for (let i = 0; i <= tubular; i++) {
      const t = i / tubular;
      const c = curve.getPointAt(t);
      const N0 = frames.normals[i], B0 = frames.binormals[i];
      const r = lerp(r0, r1, t) * (opts.swell ? opts.swell(t) : 1);
      for (let j = 0; j < radial; j++) {
        const a = (j / radial) * Math.PI * 2;
        const u = Math.cos(a) * r, v = Math.sin(a) * r;
        pos.push(c.x + N0.x * u + B0.x * v, c.y + N0.y * u + B0.y * v, c.z + N0.z * u + B0.z * v);
      }
    }
    for (let i = 0; i < tubular; i++) for (let j = 0; j < radial; j++) {
      const a = i * radial + j, b = i * radial + (j + 1) % radial, c = (i + 1) * radial + j, d = (i + 1) * radial + (j + 1) % radial;
      idx.push(a, b, c, b, d, c);
    }
    const c0 = curve.getPointAt(0), c1 = curve.getPointAt(1);
    const i0 = pos.length / 3; pos.push(c0.x, c0.y, c0.z);
    const i1 = i0 + 1; pos.push(c1.x, c1.y, c1.z);
    for (let j = 0; j < radial; j++) {
      const jn = (j + 1) % radial;
      idx.push(i0, j, jn);
      idx.push(i1, tubular * radial + jn, tubular * radial + j);
    }
    const gg = new T3.BufferGeometry();
    gg.setAttribute('position', new T3.Float32BufferAttribute(pos, 3));
    gg.setIndex(idx);
    gg.computeVertexNormals();
    return gg;
  }
  const W0 = '#fffaf0', K0 = '#140d0c';
  // 눈: 흰자 + 검은 동공 + 반짝임
  const eyeParts = (x, y, z, s = 0.05) => [
    [sp(s, x, y, z, 0.9, 1.05, 0.9), W0],
    [sp(s * 0.56, x, y, z + s * 0.55, 1, 1, 0.85), K0],
    [sp(s * 0.2, x - s * 0.2, y + s * 0.3, z + s * 1.02), '#ffffff'],
  ];

  function buildGuardian(kind) {
    const c = TEAM_PRESETS[kind].color;
    const p = [], g = [];
    // 공통 대좌: 두 단으로 된 원형 좌대와 금테
    p.push([lathe([[0.46, 0.0], [0.475, 0.02], [0.475, 0.085], [0.44, 0.115], [0.40, 0.13], [0.375, 0.16], [0.37, 0.175], [0.001, 0.178]], 30), c]);
    p.push([lathe([[0.36, 0.178], [0.35, 0.195], [0.28, 0.205], [0.001, 0.208]], 26), kind === 2 ? '#0b5f49' : '#1c130e']);
    g.push([ring(0.418, 0.03, 0, 0.15, 0), '#fff']);
    g.push([ring(0.482, 0.016, 0, 0.04, 0), '#fff']);

    if (kind === 0) { // 청룡 — 금빛 뿔과 수염을 단, S자로 승천하는 푸른 용
      const belly = '#ffe6a6', fin = '#37c9b0', ink = '#0f2a5e';
      // S자 몸통
      const bodyPath = new T3.CatmullRomCurve3([
        V(0.05, 0.23, -0.20), V(-0.20, 0.31, -0.10), V(-0.17, 0.46, 0.12),
        V(0.13, 0.56, 0.15), V(0.20, 0.70, -0.01), V(0.05, 0.86, -0.03), V(0.0, 0.97, 0.05),
      ]);
      p.push([taperTube(bodyPath, 0.135, 0.085, { swell: t => 0.82 + 0.26 * Math.sin(Math.PI * t) }), c]);
      // 등지느러미 가시
      for (const t of [0.18, 0.34, 0.5, 0.66]) {
        const q = bodyPath.getPointAt(t);
        p.push([cn(0.05, 0.15, q.x, q.y + 0.11, q.z - 0.045, -0.55, 0, 0.45, 6), fin]);
      }
      // 꼬리 끝 금빛 술
      g.push([cn(0.045, 0.12, 0.02, 0.24, -0.27, 2.1, 0, 0.7, 6), '#fff']);
      // 앞발
      for (const s of [-1, 1]) {
        p.push([taperTube([[s * 0.1, 0.72, 0.06], [s * 0.2, 0.64, 0.14], [s * 0.24, 0.56, 0.2]], 0.05, 0.035, { tubular: 8, radial: 6 }), c]);
        for (const k of [-1, 0, 1]) g.push([cn(0.016, 0.07, s * 0.24 + k * 0.03, 0.53, 0.24, 2.1, 0, 1, 5), '#fff']);
      }
      // 머리
      p.push([sp(0.15, 0, 1.06, 0.05, 1.05, 0.95, 1.05), c]);
      p.push([sp(0.125, 0, 1.12, 0.11, 1.0, 0.5, 0.8), ink]);
      p.push([sp(0.1, 0, 1.01, 0.21, 1.1, 0.68, 1.15), belly]);
      p.push([sp(0.055, 0, 0.95, 0.2, 1.35, 0.45, 1.0), ink]);
      for (const s of [-1, 1]) {
        p.push([sp(0.02, s * 0.045, 1.06, 0.315), ink]);
        p.push(...eyeParts(s * 0.085, 1.1, 0.165, 0.048));
        p.push([bx(0.1, 0.028, 0.03, s * 0.09, 1.15, 0.128, 0, 0, -s * 0.28), ink]);
        // 금빛 뿔
        g.push([taperTube([[s * 0.065, 1.15, 0.02], [s * 0.11, 1.23, -0.04], [s * 0.16, 1.27, -0.13]], 0.036, 0.006, { tubular: 10, radial: 6 }), '#fff']);
        // 금빛 수염
        g.push([taperTube([[s * 0.07, 1.01, 0.27], [s * 0.19, 1.05, 0.33], [s * 0.27, 0.99, 0.29], [s * 0.3, 0.92, 0.2]], 0.017, 0.004, { tubular: 10, radial: 5 }), '#fff']);
        // 아가미 지느러미
        p.push([cn(0.055, 0.15, s * 0.15, 1.13, -0.02, 0, -s * 1.05, 0.4, 6), fin]);
      }
      // 갈기
      for (let j = 0; j < 3; j++) p.push([cn(0.06, 0.17, 0, 1.04 - j * 0.09, -0.1 - j * 0.05, -1.0 - j * 0.2, 0, 0.5, 6), fin]);
    } else if (kind === 1) { // 주작 — 금관 깃과 부채꼬리, 펼친 날개를 세운 봉황
      const goldF = '#ffc05a', flame = '#ff7a35', deep = '#8f1a10', teal = '#1f9fb0';
      p.push([lathe([[0.001, 0.2], [0.13, 0.21], [0.22, 0.31], [0.235, 0.44], [0.185, 0.58], [0.12, 0.68], [0.085, 0.74], [0.085, 0.78], [0.001, 0.785]], 24), c]);
      // 목 둘레 깃 고리
      p.push([lathe([[0.13, 0.655], [0.165, 0.675], [0.155, 0.7], [0.095, 0.725]], 24), goldF]);
      // 가슴 금빛 깃
      for (const [yy, zz, rr] of [[0.6, 0.175, 0.07], [0.51, 0.21, 0.08], [0.41, 0.225, 0.08]]) p.push([cn(rr, 0.13, 0, yy, zz, Math.PI, 0, 0.5, 8), goldF]);
      // 머리
      p.push([sp(0.14, 0, 0.875, 0.03, 1, 0.96, 1.02), c]);
      p.push([sp(0.06, 0, 0.8, 0.12, 1.1, 0.5, 0.8), deep]);                   // 턱 아래 붉은 깃
      g.push([cn(0.06, 0.21, 0, 0.862, 0.205, Math.PI / 2, 0, 0.8, 8), '#fff']); // 부리
      g.push([cn(0.035, 0.1, 0, 0.815, 0.185, Math.PI / 2, 0, 0.8, 6), '#e8b84a']); // 아랫부리
      for (const s of [-1, 1]) p.push(...eyeParts(s * 0.085, 0.9, 0.15, 0.046));
      // 머리 깃
      p.push([cn(0.05, 0.28, 0, 1.08, -0.02, -0.28, 0, 0.45, 6), goldF]);
      p.push([cn(0.042, 0.23, -0.09, 1.04, -0.03, -0.42, 0.4, 0.45, 6), flame]);
      p.push([cn(0.042, 0.23, 0.09, 1.04, -0.03, -0.42, -0.4, 0.45, 6), flame]);
      // 날개
      for (const s of [-1, 1]) {
        p.push([sp(0.17, s * 0.265, 0.52, -0.01, 0.36, 0.95, 0.72, 0.25, 0, -s * 0.55), deep]);
        for (let k = 0; k < 3; k++) {
          p.push([cn(0.08 - k * 0.008, 0.38 - k * 0.05, s * (0.33 + k * 0.06), 0.65 - k * 0.07, -0.03 - k * 0.02, 0.1, -s * (0.42 + k * 0.28), 0.4, 6), k === 0 ? flame : k === 1 ? goldF : deep]);
        }
      }
      // 부채꼬리
      p.push([taperTube([[0, 0.3, -0.15], [0, 0.32, -0.32], [0, 0.46, -0.46], [0, 0.62, -0.5]], 0.045, 0.022, { tubular: 12, radial: 6 }), goldF]);
      p.push([sp(0.05, 0, 0.65, -0.51, 1, 1.25, 0.7), teal]);
      for (const s of [-1, 1]) {
        p.push([taperTube([[s * 0.05, 0.28, -0.14], [s * 0.15, 0.3, -0.3], [s * 0.22, 0.44, -0.42], [s * 0.2, 0.58, -0.45]], 0.04, 0.018, { tubular: 12, radial: 6 }), flame]);
        p.push([sp(0.042, s * 0.195, 0.6, -0.455, 1, 1.25, 0.7), teal]);
      }
    } else if (kind === 2) { // 백호 — 줄무늬와 금목걸이를 두른 앉은 흰 호랑이
      const W = '#fffaf0', stripe = '#1d1512', pink = '#f08a94', amber = '#f4a93c';
      p.push([lathe([[0.001, 0.2], [0.2, 0.21], [0.275, 0.32], [0.27, 0.46], [0.22, 0.59], [0.16, 0.71], [0.001, 0.73]], 24), W]);
      // 몸통을 감는 줄무늬 띠 (3줄)
      for (const [y0, y1, rz, ry] of [[0.335, 0.375, 0.12, 0.2], [0.415, 0.455, -0.1, -0.15], [0.5, 0.535, 0.09, 0.25]]) {
        const rr = y => y < 0.32 ? 0.275 : y < 0.46 ? 0.27 : y < 0.59 ? 0.22 : 0.16;
        const band = lathe([[rr(y0) * 1.012, y0], [rr(y1) * 1.012, y1]], 24).rotateZ(rz).rotateY(ry);
        p.push([band, stripe]);
      }
      p.push([cn(0.105, 0.2, 0, 0.57, 0.25, Math.PI, 0, 0.6, 8), W]);         // 가슴털
      for (const s of [-1, 1]) {
        p.push([cyl(0.06, 0.075, 0.3, s * 0.12, 0.36, 0.235), W]);            // 앞다리
        p.push([sp(0.085, s * 0.12, 0.225, 0.285, 1.1, 0.7, 1.3), W]);        // 앞발
        for (let k = -1; k <= 1; k++) p.push([sp(0.017, s * 0.12 + k * 0.04, 0.2, 0.375, 0.7, 0.7, 0.7), stripe]);
      }
      // 머리
      p.push([sp(0.2, 0, 0.92, 0.04, 1.08, 0.96, 1.0), W]);
      for (const s of [-1, 1]) p.push([sp(0.095, s * 0.17, 0.85, 0.06, 1, 1, 0.95), W]);
      p.push([sp(0.1, 0, 0.85, 0.2, 1.15, 0.82, 0.85), W]);
      p.push([cn(0.04, 0.055, 0, 0.885, 0.275, Math.PI / 2, 0, 0.8, 3), pink]);
      p.push([sp(0.03, 0, 0.782, 0.245, 1.5, 0.4, 0.5), stripe]);
      for (const s of [-1, 1]) {
        p.push([sp(0.05, s * 0.092, 0.95, 0.212, 1.15, 0.85, 0.5), stripe]);
        p.push([sp(0.032, s * 0.092, 0.95, 0.235, 1, 1, 0.5), amber]);
        p.push([sp(0.012, s * 0.092 - 0.013, 0.966, 0.255), '#ffffff']);
        p.push([bx(0.085, 0.02, 0.025, s * 0.095, 1.015, 0.212, 0, 0, -s * 0.22), stripe]);
        p.push([cn(0.085, 0.16, s * 0.17, 1.115, 0.0, -0.08, -s * 0.3, 0.55, 8), W]);
        p.push([cn(0.05, 0.1, s * 0.17, 1.1, 0.035, -0.08, -s * 0.3, 0.45, 6), pink]);
        p.push([sp(0.022, s * 0.208, 0.87, 0.075, 0.35, 0.85, 1.5, 0, 0, s * 0.35), stripe]);
        p.push([sp(0.022, s * 0.205, 0.8, 0.075, 0.35, 0.8, 1.3, 0, 0, s * 0.2), stripe]);
      }
      // 이마 무늬
      p.push([bx(0.115, 0.018, 0.018, 0, 1.072, 0.175), stripe]);
      p.push([bx(0.09, 0.018, 0.018, 0, 1.02, 0.207), stripe]);
      p.push([bx(0.018, 0.085, 0.018, 0, 1.05, 0.196), stripe]);
      // 금목걸이 + 방울
      g.push([ring(0.185, 0.03, 0, 0.72, 0.02), '#fff']);
      g.push([sp(0.055, 0, 0.675, 0.2), '#fff']);
      // 꼬리
      const tailPts = [[0.06, 0.25, -0.24], [0.20, 0.30, -0.36], [0.30, 0.48, -0.36], [0.25, 0.66, -0.28]];
      p.push([taperTube(tailPts, 0.06, 0.03, { tubular: 14, radial: 7 }), W]);
      const tailCurve = new T3.CatmullRomCurve3(tailPts.map(q => V(...q)));
      for (const t of [0.35, 0.6, 0.86]) { const q = tailCurve.getPointAt(t); p.push([sp(lerp(0.06, 0.03, t) * 1.2, q.x, q.y, q.z), stripe]); }
    } else { // 현무 — 등껍질에 금빛 마름모를 박고 뱀이 감긴 거북
      const em = '#5cc48c', emD = '#2f8f66', shellC = '#4c1d95', snakeC = '#e2402a';
      p.push([new T3.CylinderGeometry(0.31, 0.33, 0.08, 24).scale(1, 1, 1.15).translate(0, 0.24, -0.02), '#e8d9a0']);
      p.push([new T3.SphereGeometry(0.31, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, 0.78, 1.15).translate(0, 0.27, -0.02), shellC]);
      // 등껍질 금빛 문양
      g.push([cyl(0.075, 0.085, 0.035, 0, 0.505, -0.02, 6), '#fff']);
      for (let i = 0; i < 6; i++) {
        const a = i * Math.PI / 3 + 0.26, th = 0.95;
        const px = 0.31 * Math.sin(th) * Math.cos(a), py = 0.27 + 0.242 * Math.cos(th), pz = -0.02 + 0.356 * Math.sin(th) * Math.sin(a);
        const n = V(Math.sin(th) * Math.cos(a) / 0.31, Math.cos(th) / 0.242, Math.sin(th) * Math.sin(a) / 0.356).normalize();
        const q = new T3.CylinderGeometry(0.05, 0.06, 0.035, 6);
        q.applyQuaternion(new T3.Quaternion().setFromUnitVectors(V(0, 1, 0), n));
        q.translate(px, py, pz);
        g.push([q, '#fff']);
      }
      // 다리 네 개
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
        p.push([cyl(0.07, 0.09, 0.2, sx * 0.235, 0.23, sz * 0.22 - 0.02, 8), em]);
        p.push([sp(0.085, sx * 0.245, 0.19, sz * 0.25 - 0.02, 1, 0.55, 1.15), em]);
      }
      // 꼬리
      p.push([cn(0.055, 0.17, 0, 0.27, -0.43, -Math.PI / 2, 0, 0.9, 6), em]);
      // 목·머리
      p.push([taperTube([[0, 0.33, 0.2], [0, 0.42, 0.34], [0, 0.5, 0.45]], 0.085, 0.07, { tubular: 10, radial: 8 }), em]);
      p.push([sp(0.115, 0, 0.53, 0.5, 1.0, 0.85, 1.12), em]);
      p.push([sp(0.06, 0, 0.495, 0.585, 1.2, 0.6, 0.7), emD]);
      for (const s of [-1, 1]) {
        p.push(...eyeParts(s * 0.06, 0.565, 0.555, 0.042));
        p.push([sp(0.013, s * 0.03, 0.535, 0.635), K0]);
      }
      // 등껍질을 감고 오르는 뱀
      const sn = new T3.CatmullRomCurve3([V(0.18, 0.34, -0.22), V(0.35, 0.47, -0.13), V(0.27, 0.63, -0.02), V(0.04, 0.79, -0.11), V(-0.12, 0.95, -0.02), V(-0.07, 1.06, 0.11)]);
      p.push([taperTube(sn, 0.07, 0.05, { tubular: 22, radial: 8 }), snakeC]);
      p.push([sp(0.085, -0.055, 1.09, 0.15, 1.0, 0.75, 1.3), snakeC]);
      p.push([sp(0.04, -0.055, 1.085, 0.24, 1.15, 0.55, 0.5), '#ffd27a']);
      for (const s of [-1, 1]) {
        p.push([sp(0.03, -0.055 + s * 0.05, 1.115, 0.17, 0.8, 1, 0.6), W0]);
        p.push([sp(0.015, -0.055 + s * 0.05, 1.115, 0.195), K0]);
      }
      g.push([cn(0.012, 0.09, -0.055, 1.06, 0.3, Math.PI / 2, 0, 0.5, 4), '#fff']);
    }
    return [mergeParts(p), mergeParts(g)];
  }
  const GUARDIAN = [0, 1, 2, 3].map(k => buildGuardian(k));
  const cerMat = new T3.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.34, clearcoat: 0.6, clearcoatRoughness: 0.2, envMapIntensity: 0.85 });
  const tokenGoldMat = new T3.MeshStandardMaterial({ color: '#e3a73c', vertexColors: true, metalness: 0.92, roughness: 0.28, envMapIntensity: 1.0 });

  const tokenGroup = new T3.Group();
  floatGroup.add(tokenGroup);
  let tokens = []; // tokens[teamId][pieceId]
  // 말 발밑 접지 그림자 (입체감)
  const blobTex = makeTex(96, 96, (x, w) => {
    const gr = x.createRadialGradient(w / 2, w / 2, 2, w / 2, w / 2, w / 2);
    gr.addColorStop(0, 'rgba(8,3,2,0.72)'); gr.addColorStop(0.55, 'rgba(8,3,2,0.38)'); gr.addColorStop(1, 'rgba(8,3,2,0)');
    x.fillStyle = gr; x.fillRect(0, 0, w, w);
  }, { redraw: false });
  const blobGeo = new T3.PlaneGeometry(1.12, 1.12).rotateX(-Math.PI / 2);
  const blobMat = new T3.MeshBasicMaterial({ map: blobTex, transparent: true, opacity: 0.62, depthWrite: false, toneMapped: false });

  function buildTokens(state) {
    for (const arr of tokens) for (const tk of arr) tokenGroup.remove(tk);
    tokens = state.teams.map(team => {
      const arr = [];
      for (const piece of team.pieces) {
        const tk = new T3.Group();
        const kind = team.id % 4;
        const body = new T3.Mesh(GUARDIAN[kind][0], cerMat);
        const gold = new T3.Mesh(GUARDIAN[kind][1], tokenGoldMat);
        body.castShadow = true; gold.castShadow = true;
        const blob = new T3.Mesh(blobGeo, blobMat);
        blob.position.y = 0.012; blob.renderOrder = 1;
        tk.add(body, gold, blob);
        tk.userData.token = { teamId: team.id, pieceId: piece.id };
        tokenGroup.add(tk);
        arr.push(tk);
      }
      return arr;
    });
    syncTokens(state);
    // 등장 팝
    const arrs = tokens.flat();
    arrs.forEach((tk, i) => {
      if (!tk.visible) return;
      tk.scale.setScalar(0.01);
      tween(0.4 + i * 0.02, (k) => { tk.scale.setScalar(0.01 + 0.99 * k); }, ease.back);
    });
  }

  function tokenPos(state, teamId, pieceId) {
    const team = state.teams[teamId];
    if (!team) return [0, -50, 0];
    const piece = team.pieces.find(p => p.id === pieceId);
    if (!piece) return [0, -50, 0];
    if (piece.status === 'finished') return [0, -50, 0];
    if (piece.status === 'waiting') {
      const waitIdx = team.pieces.filter(p => p.status === 'waiting').indexOf(piece);
      const [dx, dz] = DOCK_POS[teamId] || DOCK_POS[0];
      const [ox, oz] = DOCK_SLOTS[waitIdx % DOCK_SLOTS.length];
      return [dx + ox, 0.34, dz + oz];
    }
    const stack = team.pieces.filter(p => p.status === 'board' && p.nodeId === piece.nodeId);
    const layer = stack.indexOf(piece);
    return nodeRest(piece.nodeId, layer);
  }

  function nodeRest(nodeId, layer = 0) {
    const n = NODES[nodeId] || NODES[0];
    return [n.x, TOP + (isSpecialNode(nodeId) ? TILE_H : 0) + layer * STACK_DY, n.z];
  }

  /** 판 위 말이 향할 방향(걸어온 길의 진행 방향, 모르면 앞으로 갈 칸 방향) */
  function tokenYawFor(piece) {
    const cur = NODES[piece.nodeId];
    if (!cur) return 0;
    if (piece.prevNodeId !== null && piece.prevNodeId !== undefined && Number(piece.prevNodeId) !== Number(piece.nodeId)) {
      const pv = NODES[piece.prevNodeId];
      if (pv) {
        const dx = cur.x - pv.x, dz = cur.z - pv.z;
        if (Math.hypot(dx, dz) > 1e-4) return Math.atan2(dx, dz);
      }
    }
    const nxt = getForwardChain(piece.nodeId, piece.hasLeftStart === true)[0];
    if (typeof nxt === 'number' && NODES[nxt]) {
      const nn = NODES[nxt];
      const dx = nn.x - cur.x, dz = nn.z - cur.z;
      if (Math.hypot(dx, dz) > 1e-4) return Math.atan2(dx, dz);
    }
    return Math.atan2(GOAL_POS[0] - cur.x, GOAL_POS[2] - cur.z);
  }

  function syncTokens(state) {
    for (const team of state.teams) {
      const arr = tokens[team.id];
      if (!arr) continue;
      for (const piece of team.pieces) {
        const tk = arr[piece.id];
        if (!tk) continue;
        if (piece.status === 'finished') { tk.visible = false; continue; }
        const [x, y, z] = tokenPos(state, team.id, piece.id);
        tk.visible = true;
        tk.position.set(x, y, z);
        tk.scale.set(1, 1, 1);
        if (piece.status === 'waiting') tk.rotation.set(0, Math.atan2(-x, -z), 0);
        else tk.rotation.set(0, tokenYawFor(piece), 0);
      }
    }
  }

  function tokenOf(ref) {
    const arr = tokens[ref.teamId];
    return arr ? arr[ref.pieceId] : null;
  }

  /** 여러 말을 같은 시간에 포물선으로 뛰게 한다 (업힌 말은 층층이 함께) */
  function hopTokens(refs, toPositions, opts = {}) {
    const list = refs.map((r, j) => ({ t: tokenOf(r), to: toPositions[j], ref: r })).filter(x => x.t && x.to);
    if (!list.length) return Promise.resolve();
    const starts = list.map(x => x.t.position.clone());
    const dur = opts.dur ?? 0.24, arc = opts.arc ?? 0.72;
    const yaw0 = list.map(x => x.t.rotation.y);
    const yaw1 = list.map((x, j) => {
      const a = starts[j], b = x.to;
      const dx = b[0] - a[0], dz = b[2] - a[2];
      if (Math.hypot(dx, dz) < 0.05) return yaw0[j];
      return Math.atan2(dx, dz);
    });
    return tween(dur, (k) => {
      const st = Math.sin(Math.PI * k);
      list.forEach((x, j) => {
        const a = starts[j], b = x.to;
        x.t.position.set(a.x + (b[0] - a.x) * k, a.y + (b[1] - a.y) * k + st * arc, a.z + (b[2] - a.z) * k);
        const sq = 1 + st * 0.16;
        x.t.scale.set(1 / Math.sqrt(sq), sq, 1 / Math.sqrt(sq));
        if (opts.turn !== false) {
          let dy = yaw1[j] - yaw0[j];
          dy = Math.atan2(Math.sin(dy), Math.cos(dy));
          x.t.rotation.y = yaw0[j] + dy * Math.min(1, k * 1.4);
        }
      });
    }, ease.lin).then(() => {
      list.forEach((x, j) => {
        const b = x.to;
        x.t.position.set(b[0], b[1], b[2]);
        x.t.scale.set(1, 1, 1);
        if (opts.turn !== false) x.t.rotation.y = yaw1[j];
      });
    });
  }

  /** 잡힌 말이 높이 솟아 회전하며 대기석으로 날아간다 */
  function flyTokens(refs, toPositions, opts = {}) {
    const list = refs.map((r, j) => ({ t: tokenOf(r), to: toPositions[j] })).filter(x => x.t && x.to);
    if (!list.length) return Promise.resolve();
    const starts = list.map(x => x.t.position.clone());
    const dur = opts.dur ?? 0.85, arc = opts.arc ?? 3.0;
    const r0 = list.map(() => rnd(0, 6.28));
    return tween(dur, (k) => {
      list.forEach((x, j) => {
        const a = starts[j], b = x.to;
        x.t.position.set(a.x + (b[0] - a.x) * k, a.y + (b[1] - a.y) * k + Math.sin(Math.PI * k) * arc, a.z + (b[2] - a.z) * k);
        x.t.rotation.set(k * Math.PI * 4, r0[j] + k * Math.PI * 3, k * Math.PI * 2);
      });
    }, ease.out).then(() => {
      list.forEach(x => {
        const b = x.to;
        x.t.rotation.set(0, 0, 0);
        x.t.position.set(b[0], b[1], b[2]);
      });
    });
  }

  /** 완주: 완주문으로 날아가 하늘로 승천하며 사라진다 */
  function animateGoal(refs) {
    const list = refs.map(tokenOf).filter(Boolean);
    if (!list.length) return Promise.resolve();
    const starts = list.map(t => t.position.clone());
    const gate = V(GOAL_POS[0], GOAL_POS[1], GOAL_POS[2] + 0.25);
    return tween(0.7, (k) => {
      list.forEach((t, j) => {
        const a = starts[j];
        t.position.set(lerp(a.x, gate.x, k), lerp(a.y, gate.y, k) + Math.sin(Math.PI * k) * 1.6, lerp(a.z, gate.z, k));
        t.rotation.y += 0.14;
        t.scale.setScalar(1 - k * 0.3);
      });
    }, ease.io).then(() => tween(0.55, (k) => {
      list.forEach((t, j) => {
        t.position.y = gate.y + k * 4.5;
        t.scale.setScalar(0.7 * (1 - k));
        t.rotation.y += 0.22;
      });
    }, ease.out)).then(() => {
      list.forEach(t => { t.visible = false; t.scale.set(1, 1, 1); t.rotation.set(0, 0, 0); });
    });
  }

  function popTokens(refs) {
    for (const r of refs) {
      const tk = tokenOf(r);
      if (!tk) continue;
      tween(0.36, (k) => { tk.scale.setScalar(1 + Math.sin(Math.PI * k) * 0.22); }, ease.lin).then(() => tk.scale.set(1, 1, 1));
    }
  }

  /* ================================================================ sticks (윷가락) */
  const sticks = [];
  const stickGroup = new T3.Group();
  floatGroup.add(stickGroup);
  {
    const barkTex = makeTex(512, 128, (x) => {
      x.fillStyle = '#7a3f1a'; x.fillRect(0, 0, 512, 128);
      for (let i = 0; i < 120; i++) {
        x.strokeStyle = i % 2 ? '#8f5226' : '#5f2f12'; x.lineWidth = 2;
        const y = rnd(128); x.beginPath(); x.moveTo(0, y); x.bezierCurveTo(170, y + rnd(-9, 9), 340, y + rnd(-9, 9), 512, y); x.stroke();
      }
    }, { redraw: false });
    const woodTex = (bbang) => makeTex(512, 128, (x) => {
      x.fillStyle = '#fbe3b0'; x.fillRect(0, 0, 512, 128);
      for (let i = 0; i < 40; i++) {
        x.strokeStyle = '#e8bf7c'; x.lineWidth = 2;
        const y = rnd(128); x.beginPath(); x.moveTo(0, y); x.bezierCurveTo(170, y + rnd(-14, 14), 340, y + rnd(-14, 14), 512, y); x.stroke();
      }
      if (bbang) {
        x.fillStyle = '#c92f1c'; x.beginPath(); x.arc(256, 64, 44, 0, 7); x.fill();
        x.fillStyle = '#fff'; x.font = '58px "Do Hyeon", "Noto Sans CJK KR", sans-serif';
        x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText('빽', 256, 68);
      }
    }, { redraw: false });
    const taper = (g) => {
      const p = g.attributes.position;
      for (let i = 0; i < p.count; i++) {
        const k = 1 - 0.3 * Math.abs(p.getX(i) / (SL / 2)) ** 2.4;
        p.setY(i, p.getY(i) * k); p.setZ(i, p.getZ(i) * k);
      }
      g.computeVertexNormals();
      return g;
    };
    const barkMat = new T3.MeshPhysicalMaterial({ map: barkTex.clone(), roughness: 0.42, clearcoat: 0.35, clearcoatRoughness: 0.3, envMapIntensity: 0.7 });
    barkMat.map.center.set(0.5, 0.5); barkMat.map.rotation = Math.PI / 2; barkMat.map.needsUpdate = true;
    const capMat = std({ color: '#e8bf7c', roughness: 0.6, side: T3.DoubleSide });
    for (let i = 0; i < 4; i++) {
      const grp = new T3.Group();
      const shell = new T3.Mesh(taper(new T3.CylinderGeometry(SR, SR, SL, 18, 14, true, 0, Math.PI).rotateZ(Math.PI / 2)), barkMat);
      const flat = new T3.Mesh(taper(new T3.PlaneGeometry(SL, SR * 2, 14, 1).rotateX(Math.PI / 2)), std({ map: woodTex(i === 0), roughness: 0.55 }));
      grp.add(shell, flat);
      for (const s of [-1, 1]) {
        const cap = new T3.Mesh(new T3.CircleGeometry(SR * 0.72, 14, 0, Math.PI).rotateY(s * Math.PI / 2).translate(s * SL / 2, 0, 0), capMat);
        cap.scale.set(1, 1, 1);
        grp.add(cap);
      }
      grp.children.forEach(m => { m.castShadow = true; });
      grp.rotation.order = 'YXZ';
      stickGroup.add(grp);
      sticks.push(grp);
    }
  }
  const liftStick = (a) => { const c = Math.cos(a); return SR * (c < 0 ? 1 : Math.abs(Math.sin(a))); };

  function sticksIdle() {
    sticks.forEach((s, i) => {
      s.position.set(rnd(-0.08, 0.08), MAT_Y + 0.004, MAT_Z + (i - 1.5) * 0.62);
      s.rotation.set(0, 0.06 * (i - 1.5), 0);
    });
  }
  sticksIdle();

  let charging = false, chargePower = 0;
  function applyChargePose(t) {
    const shake = 0.015 + chargePower * 0.05;
    sticks.forEach((s, i) => {
      s.position.set(
        (i - 1.5) * 0.22 + rnd(-1, 1) * shake,
        MAT_Y + 0.72 + chargePower * 0.3 + (i > 1 ? 0.12 : 0) + Math.sin(t * 12 + i * 1.3) * 0.02 + rnd(-1, 1) * shake,
        MAT_Z - 0.35 + rnd(-1, 1) * shake,
      );
      s.rotation.set(i * 1.1 + Math.sin(t * 9 + i) * 0.14, 0.25 * (i - 1.5), 0.18 + Math.sin(t * 7 + i) * 0.1);
    });
  }

  function throwSticks(flags, pow, onBounce) {
    const yaw = rnd(-0.32, 0.32);
    const gap = rnd(0.62, 0.72);
    const T = 0.76 + pow * 0.3, B1 = 0.3, B2 = 0.16, ALL = T + B1 + B2;
    const apex = 2.2 + pow * 3.3;
    const order = [0, 1, 2, 3].sort(() => rnd() - 0.5);
    const plans = sticks.map((s, i) => {
      const o = (order[i] - 1.5) * gap;
      const q = rnd(-0.18, 0.18);
      return {
        s, p0: s.position.clone(),
        x: Math.sin(yaw) * o + Math.cos(yaw) * q + rnd(-0.08, 0.08),
        z: MAT_Z + Math.cos(yaw) * o - Math.sin(yaw) * q,
        yaw: yaw + rnd(-0.07, 0.07),
        yaw0: rnd(-2.2, 2.2) - s.rotation.y,
        end: flags[i] ? Math.PI : 0,
        flat: !!flags[i],
        spin: (rnd() < 0.5 ? -1 : 1) * Math.PI * 2 * (2 + Math.floor(rnd(3))),
        roll: (rnd() < 0.5 ? -1 : 1) * Math.PI * 2 * (1 + Math.floor(rnd(2))),
        delay: rnd(0, 0.03),
        hit: 0,
      };
    });
    return tween(ALL + 0.14, (_, raw) => {
      for (const p of plans) {
        const q = clamp(raw - p.delay, 0, ALL);
        const u = q / ALL;
        const a = p.end + p.spin * Math.pow(1 - u, 1.7);
        const f = Math.min(1, q / T);
        let y = MAT_Y + liftStick(a);
        if (q < T) y += (p.p0.y - (MAT_Y + liftStick(a))) * (1 - f) + 4 * apex * f * (1 - f);
        else if (q < T + B1) { const k = (q - T) / B1; y += 4 * 0.52 * k * (1 - k); }
        else { const k = (q - T - B1) / B2; y += 4 * 0.14 * k * (1 - k); }
        if (q >= T && p.hit === 0) { p.hit = 1; if (onBounce) onBounce(1); }
        if (q >= T + B1 && p.hit === 1) { p.hit = 2; if (onBounce) onBounce(0.55); }
        p.s.position.set(lerp(p.p0.x, p.x, f), y, lerp(p.p0.z, p.z, f));
        p.s.rotation.set(a, p.yaw + p.yaw0 * (1 - f), p.roll * (1 - u) * (1 - u));
      }
    }, ease.lin).then(() => {
      plans.forEach(p => {
        p.s.position.set(p.x, MAT_Y + (p.flat ? SR : 0.004), p.z);
        p.s.rotation.set(p.end, p.yaw, 0);
      });
    });
  }

  /* ================================================================ particles */
  const PN = 520;
  const pMesh = new T3.InstancedMesh(
    new T3.PlaneGeometry(0.17, 0.12),
    new T3.MeshBasicMaterial({ side: T3.DoubleSide, toneMapped: false, transparent: true, depthWrite: false }),
    PN,
  );
  pMesh.instanceMatrix.setUsage(T3.DynamicDrawUsage);
  pMesh.frustumCulled = false;
  scene.add(pMesh);
  const parts = [];
  const dummy = new T3.Object3D();
  const tmpColor = new T3.Color();
  const petalN = calm ? 0 : 72;
  for (let i = 0; i < PN; i++) {
    const q = { life: 0, max: 1, p: V(0, -100, 0), v: V(0, 0, 0), r: V(rnd(6), rnd(6), rnd(6)), vr: V(rnd(-4, 4), rnd(-4, 4), rnd(-4, 4)), grav: 6, drag: 1.1, size: 1, petal: i < petalN, ph: rnd(0, 6.28) };
    parts.push(q);
    pMesh.setColorAt(i, tmpColor.set('#ffffff'));
    if (q.petal) {
      q.p.set(rnd(-18, 18), rnd(0.5, 9), rnd(-13, 11));
      q.v.set(-rnd(0.25, 0.6), -rnd(0.08, 0.22), rnd(-0.08, 0.08));
      q.r.set(rnd(0, 6), rnd(0, 6), rnd(0, 6));
      q.vr.set(rnd(-1.2, 1.2), rnd(-1.2, 1.2), rnd(-1.2, 1.2));
      pMesh.setColorAt(i, tmpColor.set(['#ffd6dc', '#ffeef0', '#ff9fb0', '#ffe2a8'][i % 4]));
    }
  }
  pMesh.instanceColor.needsUpdate = true;
  let pi = petalN;

  function dust(pos, n, colors, power = 5, opts = {}) {
    if (calm) n = Math.max(1, Math.ceil(n * 0.35));
    for (let k = 0; k < n; k++) {
      const q = parts[pi];
      q.life = q.max = rnd(opts.lifeMin ?? 0.6, opts.lifeMax ?? 1.5);
      q.p.set(pos[0] + rnd(-0.12, 0.12), pos[1] + rnd(-0.05, 0.05), pos[2] + rnd(-0.12, 0.12));
      const ang = rnd(0, Math.PI * 2);
      const spd = rnd(0.25, 1) * power;
      const spread = opts.spread ?? 1;
      q.v.set(Math.cos(ang) * spd * spread, rnd(0.4, 1.3) * power * (opts.up ?? 0.8), Math.sin(ang) * spd * spread);
      q.grav = opts.grav ?? 7;
      q.drag = opts.drag ?? 1.1;
      q.size = opts.size ?? rnd(0.8, 1.5);
      q.vr.set(rnd(-8, 8), rnd(-8, 8), rnd(-8, 8));
      pMesh.setColorAt(pi, tmpColor.set(colors[k % colors.length]));
      pi = pi + 1 < PN ? pi + 1 : petalN;
    }
    pMesh.instanceColor.needsUpdate = true;
  }

  function confetti(n = 90, pos) {
    const p = pos || [0, 4.6, 0.5];
    dust(p, n, ['#ffd34d', '#ff6a4d', '#4cc9f0', '#fff3d0', '#7be8c0', '#ff8fb0', '#c084fc'], 6.5, { up: 1.1, spread: 1.5, grav: 4.2, drag: 0.85, lifeMin: 1.2, lifeMax: 2.6, size: 1.35 });
  }

  /* ================================================================ target markers / source rings */
  const targetGroup = new T3.Group();
  floatGroup.add(targetGroup);
  const targetMarkers = [];
  function makeTargetMarker() {
    const g = new T3.Group();
    const ringMat = new T3.MeshBasicMaterial({ color: '#ffd34d', transparent: true, opacity: 0.95, side: T3.DoubleSide, depthWrite: false, toneMapped: false });
    const ring = new T3.Mesh(new T3.RingGeometry(0.43, 0.61, 64), ringMat);
    ring.rotation.x = -Math.PI / 2; ring.position.y = 0.05; g.add(ring);
    const ring2 = new T3.Mesh(new T3.RingGeometry(0.62, 0.68, 64), ringMat.clone());
    ring2.material.color.set('#fffde8');
    ring2.rotation.x = -Math.PI / 2; ring2.position.y = 0.05; g.add(ring2);
    const beam = makeBeam('#ffd34d', 0.32, 0.42, 1.5, 0.32); g.add(beam);
    const disc = new T3.Mesh(new T3.CircleGeometry(0.82, 24), new T3.MeshBasicMaterial({ color: '#ffd34d', transparent: true, opacity: 0, depthWrite: false, side: T3.DoubleSide }));
    disc.rotation.x = -Math.PI / 2; disc.position.y = 0.055; g.add(disc);
    g.visible = false;
    targetGroup.add(g);
    return { g, ring, ring2, beam, disc, phase: 0, isGoal: false, used: false };
  }
  function clearTargets() {
    for (const m of targetMarkers) { m.g.visible = false; m.used = false; m.disc.userData.pick = null; m.beam.userData.pick = null; }
  }
  function showTargets(list) {
    clearTargets();
    let used = 0;
    list.forEach((item, i) => {
      const m = targetMarkers[used] || makeTargetMarker();
      targetMarkers[used] = m; used++;
      const isGoal = item.toNode === null || item.toNode === undefined;
      let pos;
      if (isGoal) pos = [GOAL_POS[0], GOAL_POS[1] - 0.45, GOAL_POS[2] + 0.25];
      else { const r = nodeRest(item.toNode, 0); pos = [r[0], r[1], r[2]]; }
      m.g.position.set(pos[0], pos[1], pos[2]);
      m.g.scale.setScalar(isGoal ? 1.55 : 1);
      m.g.visible = true; m.used = true; m.isGoal = isGoal; m.phase = i * 1.1;
      m.disc.userData.pick = { kind: 'target', index: i };
      m.beam.userData.pick = { kind: 'target', index: i };
    });
  }

  const sourceRings = [];
  const sourceRingGroup = new T3.Group();
  floatGroup.add(sourceRingGroup);
  function getSourceRing(i) {
    if (!sourceRings[i]) {
      const m = new T3.Mesh(new T3.RingGeometry(0.48, 0.6, 36), new T3.MeshBasicMaterial({ color: '#ffe08a', transparent: true, opacity: 0.9, side: T3.DoubleSide, depthWrite: false, toneMapped: false }));
      m.rotation.x = -Math.PI / 2; m.visible = false;
      sourceRingGroup.add(m);
      sourceRings[i] = m;
    }
    return sourceRings[i];
  }
  let sourceRefs = [];
  function clearSourceRings() {
    sourceRefs = [];
    for (const r of sourceRings) { r.visible = false; r.userData.pick = null; }
  }
  function showSourceRings(list) {
    clearSourceRings();
    sourceRefs = list.filter(x => x);
    sourceRefs.forEach((item, i) => {
      const ring = getSourceRing(i);
      ring.visible = true;
      ring.userData.pick = { kind: 'token', teamId: item.teamId, pieceId: item.pieceId };
      ring.userData.ref = item;
    });
  }

  /* ================================================================ lanterns */
  const lanterns = [];
  {
    const buildLantern = (color) => {
      const g = new T3.Group();
      const petalMat = emis(color, 0.9, { roughness: 0.6 });
      for (let ring = 0; ring < 2; ring++) {
        const n = ring === 0 ? 8 : 6;
        for (let i = 0; i < n; i++) {
          const a = (i / n) * Math.PI * 2 + ring * 0.4;
          const petal = new T3.Mesh(new T3.SphereGeometry(0.1, 8, 6), petalMat);
          petal.scale.set(0.55, 1.3, 0.3);
          petal.position.set(Math.cos(a) * (ring === 0 ? 0.15 : 0.08), 0.14 + ring * 0.03, Math.sin(a) * (ring === 0 ? 0.15 : 0.08));
          petal.rotation.y = Math.PI / 2 - a;
          petal.rotation.x = 0.25;
          g.add(petal);
        }
      }
      const core = new T3.Mesh(new T3.SphereGeometry(0.085, 10, 8), emis('#fff1c0', 1.5, { roughness: 0.4 }));
      core.position.y = 0.19; g.add(core);
      const base = new T3.Mesh(new T3.CylinderGeometry(0.17, 0.2, 0.05, 14), std({ color: '#1f5a3c', roughness: 0.8 }));
      base.position.y = 0.02; g.add(base);
      const glow = glowSprite(color, 1.25); glow.position.y = 0.24; glow.material.opacity = 0.5; g.add(glow);
      return g;
    };
    const LCOLORS = ['#ff8fa3', '#ffb36b', '#ffd27a', '#ff7d8a', '#ffc38a', '#ffa0c0', '#ffe3a1'];
    for (let i = 0; i < 14; i++) {
      const a = (i / 14) * Math.PI * 2 + rnd(-0.16, 0.16);
      const r = 12.5 + rnd(0, 9);
      const g = buildLantern(LCOLORS[i % LCOLORS.length]);
      g.position.set(Math.cos(a) * r, WATER_Y + 0.1, Math.sin(a) * r * 0.8 - 2);
      g.scale.setScalar(rnd(1.05, 1.6));
      const refl = glowSprite(LCOLORS[i % LCOLORS.length], 1.9); refl.position.y = -0.12; refl.material.opacity = 0.22; g.add(refl);
      scene.add(g);
      lanterns.push({ g, a, r, ph: rnd(0, 6.28), spd: rnd(0.015, 0.04) * (i % 2 ? 1 : -1) });
    }
  }

  /* ================================================================ camera */
  const cam = {
    yaw: 0, yawT: 0, pitch: DEFAULT_PITCH, pitchT: DEFAULT_PITCH, zoom: 1, zoomT: 1,
    fitDist: 26, insets: { l: 0, t: 0, r: 1, b: 1 }, dirty: true,
    punch: 0, shake: 0, activeTeams: 2,
  };
  const cine = { mix: 0, mixT: 0, zoom: 1, zoomT: 1, pitch: 0.74, pitchT: 0.74, focus: BOARD_LOOK.clone() };
  let framePts = [];
  function rebuildFramePts(activeTeams) {
    cam.activeTeams = activeTeams;
    const pts = [];
    const PB = 5.63;
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) { pts.push(V(sx * PB, 0.6, sz * PB)); pts.push(V(sx * PB, -1.02, sz * PB)); pts.push(V(sx * 4.98, 0.9, sz * 4.98)); }
    // 멍석은 던질 때만 보여주므로 평소 화면 맞춤에서 제외한다.

    // 완주문
    pts.push(V(-1.0, GOAL_POS[1] + 1.0, GOAL_POS[2]), V(1.0, GOAL_POS[1] + 1.0, GOAL_POS[2]), V(0, GOAL_POS[1] - 1.1, GOAL_POS[2]));
    // 대기석 깃발 (활성 팀만)
    for (let i = 0; i < Math.min(4, activeTeams); i++) {
      const [dx, dz] = DOCK_POS[i];
      pts.push(V(dx + Math.sign(dx) * 1.0, 0.5, dz + Math.sign(dz) * 1.0));
      pts.push(V(dx + Math.sign(dx) * 0.6, 1.75, dz + Math.sign(dz) * 0.7));
      pts.push(V(dx - Math.sign(dx) * 0.9, 0.4, dz - Math.sign(dz) * 0.9));
    }
    framePts = pts;
    cam.dirty = true;
  }
  rebuildFramePts(2);

  const tallExtra = () => (window.innerWidth / window.innerHeight < 1.1 ? 0.12 : 0);
  function computeFit() {
    const w = window.innerWidth, h = window.innerHeight;
    const tall = w / h < 1.1;
    camera.aspect = w / h;
    camera.fov = tall ? 36 : 27;
    camera.clearViewOffset();
    camera.updateProjectionMatrix();
    const yaw = cam.yawT, pitch = Math.min(1.42, cam.pitchT + tallExtra());
    const dir = V(Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch));
    const { l, t, r, b } = cam.insets;
    const rw = Math.max(80, r - l), rh = Math.max(80, b - t);
    const measure = (dist) => {
      camera.position.copy(BOARD_LOOK).addScaledVector(dir, dist);
      camera.lookAt(BOARD_LOOK);
      camera.updateMatrixWorld();
      let minX = 1e9, maxX = -1e9, minY = 1e9, maxY = -1e9;
      for (const p of framePts) {
        const v = p.clone().project(camera);
        const X = (v.x + 1) * w / 2, Y = (1 - v.y) * h / 2;
        if (X < minX) minX = X; if (X > maxX) maxX = X; if (Y < minY) minY = Y; if (Y > maxY) maxY = Y;
      }
      return { minX, maxX, minY, maxY };
    };
    let lo = 6, hi = 150;
    for (let i = 0; i < 24; i++) {
      const mid = (lo + hi) / 2;
      const bb = measure(mid);
      if (bb.maxX - bb.minX <= rw && bb.maxY - bb.minY <= rh) hi = mid; else lo = mid;
    }
    cam.fitDist = hi;
    const bb = measure(hi);
    const bbCx = (bb.minX + bb.maxX) / 2, bbCy = (bb.minY + bb.maxY) / 2;
    const cx = (l + r) / 2, cy = (t + b) / 2;
    camera.setViewOffset(w, h, bbCx - cx, bbCy - cy, w, h);
    camera.updateProjectionMatrix();
    cam.dirty = false;
  }

  function setFocus(cfg) {
    if (!cfg) { cine.mixT = 0; cine.zoomT = 1; cine.pitchT = DEFAULT_PITCH; return; }
    if (cfg.target) cine.focus.set(cfg.target[0], cfg.target[1], cfg.target[2]);
    cine.zoomT = cfg.zoom ?? 1.3;
    cine.pitchT = cfg.pitch ?? 0.74;
    cine.mixT = 1;
  }
  function punch(v) { cam.punch = Math.max(cam.punch, v); }
  function shake(v) { if (!calm) cam.shake = Math.max(cam.shake, v); }
  function resetView() { cam.yawT = 0; cam.pitchT = DEFAULT_PITCH; cam.zoomT = 1; cam.dirty = true; }

  /* ---------------------------------------------------------------- orbit input */
  const pointers = new Map();
  let drag = null, pinchD = 0;
  const pinchDist = () => {
    const arr = [...pointers.values()];
    return arr.length >= 2 ? Math.hypot(arr[0].x - arr[1].x, arr[0].y - arr[1].y) : 0;
  };
  canvas.addEventListener('pointerdown', (e) => {
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.size === 1) drag = { x: e.clientX, y: e.clientY, yaw: cam.yawT, pitch: cam.pitchT, moved: false, id: e.pointerId };
    else if (pointers.size === 2) { drag = null; pinchD = pinchDist(); }
    try { canvas.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
  });
  canvas.addEventListener('pointermove', (e) => {
    if (!pointers.has(e.pointerId)) return;
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.size >= 2) {
      const d = pinchDist();
      if (pinchD > 0 && d > 0) { cam.zoomT = clamp(cam.zoomT * (d / pinchD), 0.65, 1.95); cam.zoom = cam.zoomT; }
      pinchD = d;
      return;
    }
    if (drag && drag.id === e.pointerId) {
      const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
      if (!drag.moved && Math.hypot(dx, dy) > 6) drag.moved = true;
      if (drag.moved) {
        cam.yawT = clamp(drag.yaw - dx * 0.0062, -1.2, 1.2);
        cam.pitchT = clamp(drag.pitch + dy * 0.0052, 0.2, 1.38);
        cam.dirty = true;
      }
    }
  });
  const endPointer = (e) => {
    pointers.delete(e.pointerId);
    if (pointers.size < 2) pinchD = 0;
    if (drag && drag.id === e.pointerId) drag = null;
  };
  canvas.addEventListener('pointerup', endPointer);
  canvas.addEventListener('pointercancel', endPointer);
  canvas.addEventListener('wheel', (e) => {
    e.preventDefault();
    cam.zoomT = clamp(cam.zoomT * (1 - e.deltaY * 0.0012), 0.65, 1.95);
    if (!drag) cam.zoom = cam.zoomT;
  }, { passive: false });
  canvas.addEventListener('dblclick', () => resetView());
  canvas.addEventListener('contextmenu', (e) => e.preventDefault());

  // WebGL 컨텍스트가 잠시 끊겨도(모바일 백그라운드 전환 등) 복구되도록
  canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); window.__yutCtxLost = (window.__yutCtxLost || 0) + 1; });
  canvas.addEventListener('webglcontextrestored', () => { cam.dirty = true; window.__yutCtxRestored = (window.__yutCtxRestored || 0) + 1; });

  /* ---------------------------------------------------------------- picking */
  const raycaster = new T3.Raycaster();
  const ndc = new T3.Vector2();
  function pick(clientX, clientY) {
    const rect = canvas.getBoundingClientRect();
    ndc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
    ndc.y = -((clientY - rect.top) / rect.height) * 2 + 1;
    raycaster.setFromCamera(ndc, camera);
    const hits = raycaster.intersectObjects(floatGroup.children, true);
    for (const h of hits) {
      let o = h.object;
      while (o && o !== floatGroup) {
        const ud = o.userData;
        if (ud && ud.pick) return { ...ud.pick };
        if (ud && ud.token) return { kind: 'token', ...ud.token };
        o = o.parent;
      }
    }
    return null;
  }

  /* ================================================================ frame loop */
  let last = 0, clock = 0;
  let frameHook = null;
  function frame(now) {
    requestAnimationFrame(frame);
    const dt = last ? clamp((now - last) / 1000, 0, 0.18) : 0;
    last = now;
    clock += dt;

    for (let i = 0; i < tweens.length; i++) {
      const w = tweens[i];
      w.t += dt;
      const k = Math.min(1, w.t / w.d);
      w.f(w.e(k), Math.min(w.t, w.d));
      if (k >= 1) { tweens.splice(i--, 1); w.r(); }
    }

    // 물·하늘
    seaU.uT.value = clock;

    // 판의 부유
    floatGroup.position.y = Math.sin(clock * 0.7) * 0.045 - 0.02;
    floatGroup.rotation.z = calm ? 0 : Math.sin(clock * 0.45) * 0.006;
    floatGroup.rotation.x = calm ? 0 : Math.cos(clock * 0.55) * 0.005;

    // 특수 칸 랜드마크
    for (const key in landmarks) { const lm = landmarks[key]; if (lm && lm.update) lm.update(clock, dt); }

    // 등불
    for (const l of lanterns) {
      if (!calm) l.a += l.spd * dt;
      l.g.position.x = Math.cos(l.a) * l.r;
      l.g.position.z = Math.sin(l.a) * l.r * 0.8 - 2;
      l.g.position.y = WATER_Y + 0.1 + Math.sin(clock * 1.2 + l.ph) * 0.08;
      l.g.rotation.y = clock * 0.2 + l.ph;
    }

    // 대기석 깃발·고리
    for (let i = 0; i < dockGroups.length; i++) {
      const d = dockGroups[i];
      d.g.visible = i < cam.activeTeams;
      d.flag.rotation.y = 0.25 + Math.sin(clock * 2.2 + i) * 0.28;
      d.rim.material.emissiveIntensity = (i === cam.currentTeam ? 1.4 : 0.5) + 0.15 * Math.sin(clock * 3 + i);
      d.glow.material.opacity = i === cam.currentTeam ? 0.35 + 0.08 * Math.sin(clock * 2.4) : 0.14;
    }

    // 목적지 표식
    for (const m of targetMarkers) {
      if (!m.used) continue;
      const pulse = clock * 3 + m.phase;
      m.ring.scale.setScalar(1 + 0.09 * Math.sin(pulse));
      m.ring.material.opacity = 0.75 + 0.25 * Math.sin(pulse * 1.5);
      m.ring2.rotation.z = clock * 0.8;
      m.beam.material.opacity = 0.26 + 0.12 * Math.sin(pulse * 1.3);
    }
    // 고를 수 있는 말 발밑 고리
    sourceRefs.forEach((ref, i) => {
      const ring = sourceRings[i];
      if (!ring) return;
      const tk = tokenOf(ref);
      if (!tk || !tk.visible) { ring.visible = false; return; }
      ring.position.set(tk.position.x, tk.position.y + 0.03 + Math.sin(clock * 4 + i) * 0.02, tk.position.z);
      ring.scale.setScalar(1 + 0.07 * Math.sin(clock * 5 + i));
      ring.material.opacity = 0.7 + 0.28 * Math.sin(clock * 5 + i);
    });

    // 윷가락: 던지기 전 힘을 모으는 자세
    if (charging) applyChargePose(clock);

    // 입자
    for (let i = 0; i < PN; i++) {
      const q = parts[i];
      if (q.petal) {
        q.p.x += (q.v.x + Math.sin(clock * 0.8 + q.ph) * 0.18) * dt;
        q.p.y += (q.v.y + Math.sin(clock * 1.1 + q.ph) * 0.12) * dt;
        q.p.z += q.v.z * dt;
        if (q.p.y < WATER_Y - 0.2 || q.p.x < -20) { q.p.set(19 + rnd(0, 4), rnd(4, 9), rnd(-13, 11)); }
      } else if (q.life > 0) {
        q.life -= dt;
        q.v.y -= q.grav * dt;
        q.v.multiplyScalar(1 - Math.min(1, q.drag * dt));
        q.p.addScaledVector(q.v, dt);
        q.r.x += q.vr.x * dt; q.r.y += q.vr.y * dt; q.r.z += q.vr.z * dt;
      }
      dummy.position.copy(q.p);
      dummy.rotation.set(q.r.x, q.r.y, q.r.z);
      const sc = q.petal ? 0.85 : (q.life > 0 ? Math.max(0.001, Math.min(1, q.life * 2.4)) * q.size : 0.0001);
      dummy.scale.setScalar(sc);
      dummy.updateMatrix();
      pMesh.setMatrixAt(i, dummy.matrix);
    }
    pMesh.instanceMatrix.needsUpdate = true;

    // 카메라
    const w = window.innerWidth, h = window.innerHeight;
    if (w !== camera.userDataW || h !== camera.userDataH || lastDpr !== (window.devicePixelRatio || 1)) {
      sizeRenderer(w, h);
      camera.userDataW = w; camera.userDataH = h; cam.dirty = true;
    }
    matGroup.visible = stickGroup.visible = charging || (cine.focus.z > MAT_Z - 1 && (cine.mixT > 0 || cine.mix > 0.08));
    if (cam.dirty) computeFit();
    cam.yaw = damp(cam.yaw, cam.yawT, 12, dt);
    cam.pitch = damp(cam.pitch, cam.pitchT, 12, dt);
    cam.zoom = damp(cam.zoom, cam.zoomT, 10, dt);
    cine.mix = damp(cine.mix, cine.mixT, 5.5, dt);
    cine.zoom = damp(cine.zoom, cine.zoomT, 6, dt);
    cine.pitch = damp(cine.pitch, cine.pitchT, 5, dt);
    cam.punch *= Math.exp(-dt * 6);
    cam.shake *= Math.exp(-dt * 6.5);
    const pitch = lerp(Math.min(1.42, cam.pitch + tallExtra()), cine.pitch, cine.mix);
    const look = tmpLook.copy(BOARD_LOOK).lerp(cine.focus, cine.mix);
    const zoomF = cam.zoom * (1 + (cine.zoom - 1) * cine.mix) * (1 + cam.punch);
    // 멍석 확대는 사용자가 지정한 말판 확대율과 별도로 맞춘다.
    const throwing = cine.focus.z > MAT_Z - 1 ? cine.mix : 0;
    const throwDist = Math.max(6.3 * h / Math.max(1, cam.insets.r - cam.insets.l),
      8.2 * h / Math.max(1, cam.insets.b - cam.insets.t)) / (2 * Math.tan(camera.fov * Math.PI / 360));
    const dist = lerp(cam.fitDist / zoomF, throwDist, throwing);
    const yaw = cam.yaw * (1 - throwing);
    const dir = tmpDir.set(Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch));
    camera.position.copy(look).addScaledVector(dir, dist);
    if (cam.shake > 0.001) {
      camera.position.x += rnd(-1, 1) * cam.shake;
      camera.position.y += rnd(-1, 1) * cam.shake * 0.7;
      camera.position.z += rnd(-1, 1) * cam.shake;
    }
    camera.lookAt(look);
    camera.updateMatrixWorld();

    if (frameHook) frameHook(dt);
    renderer.render(scene, camera);
  }
  const tmpLook = new T3.Vector3(), tmpDir = new T3.Vector3();

  // 초기 배치
  setSpecialPositions({ gyeongcheon: 7, heaven: 13, underworld: 17, wolmyeong: 22 }, false);
  cam.currentTeam = -1;
  requestAnimationFrame(frame);

  /* ================================================================ API */
  return {
    setInsets(ins) { cam.insets = ins; cam.dirty = true; },
    setActiveTeams(n) { rebuildFramePts(n); },
    setCurrentTeam(i) { cam.currentTeam = i; },
    resize() { cam.dirty = true; },
    resetView,
    setSpecialPositions,
    fireSpecial(key) {
      const lm = landmarks[key];
      if (!lm || !lm.group) return;
      lm.fire();
      const p = [lm.group.position.x, lm.group.position.y + 0.5, lm.group.position.z];
      if (key === 'heaven') dust(p, 70, ['#ffe27a', '#ffd34d', '#fff3c0', '#ffb347'], 4.4, { up: 2.0, grav: -1.5, drag: 0.8, lifeMin: 0.8, lifeMax: 1.8, size: 1.1 });
      else if (key === 'underworld') dust(p, 55, ['#ff5a3c', '#c23aff', '#7a1a2a', '#ff8a5a'], 3.6, { up: -0.2, grav: 2.5, drag: 0.9, lifeMin: 0.7, lifeMax: 1.6, size: 1.05 });
      else if (key === 'wolmyeong') dust(p, 60, ['#7be8c0', '#d8ffe9', '#a0ffd0', '#ffffff'], 4.2, { up: 1.6, grav: -0.8, drag: 0.9, lifeMin: 0.8, lifeMax: 1.7, size: 1.05 });
      else dust(p, 55, ['#4cc9f0', '#9ee8ff', '#ffffff', '#2b8fb0'], 4.2, { up: 1.8, grav: -1.2, drag: 0.9, lifeMin: 0.8, lifeMax: 1.8, size: 1.05 });
    },
    buildTokens, syncTokens, tokenPos, nodeRest, hopTokens, flyTokens, animateGoal, popTokens,
    showTargets, clearTargets, showSourceRings, clearSourceRings,
    throwSticks,
    setCharging(on) { charging = !!on; if (!on) chargePower = 0; },
    setChargePower(p) { chargePower = clamp(p, 0, 1); },
    sticksIdle,
    setFocus, punch, shake, confetti, dust,
    setFrameHook(fn) { frameHook = fn; },
    pick,
    projectPoint(p) {
      const v = new T3.Vector3(p[0], p[1], p[2]).project(camera);
      return { x: (v.x + 1) * window.innerWidth / 2, y: (1 - v.y) * window.innerHeight / 2, front: v.z < 1 };
    },
    get landmarks() { return landmarks; },
  };
}
