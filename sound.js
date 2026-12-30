// 소리: 윷가락이 나무에 부딪는 소리, 북·징·가야금, 굿거리장단, 특수 칸 효과음을 Web Audio로 합성한다.
// mode: 0 = 소리 끔, 1 = 효과음만, 2 = 소리 전체(배경 장단 포함)
export const S = {
  mode: 2,
  ac: null,
  noise: null,
  out: null,
  next: 0,

  on() {
    if (!this.ac) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      this.ac = new AC();
      const c = this.ac;
      this.out = c.createDynamicsCompressor();
      this.out.connect(c.destination);
      const b = c.createBuffer(1, Math.floor(c.sampleRate * 0.4), c.sampleRate);
      const d = b.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
      this.noise = b;
    }
    if (this.ac && this.ac.state === 'suspended') this.ac.resume();
  },

  tone(type, f0, f1, dur, vol, at = 0) {
    if (!this.ac || !this.mode) return;
    const c = this.ac, t = c.currentTime + at;
    const o = c.createOscillator(), g = c.createGain();
    o.type = type;
    o.frequency.setValueAtTime(f0, t);
    o.frequency.exponentialRampToValueAtTime(Math.max(1, f1), t + dur * 0.6);
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(vol, t + 0.004);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(this.out);
    o.start(t);
    o.stop(t + dur + 0.02);
  },

  hiss(f, q, dur, vol, at = 0, type = 'bandpass') {
    if (!this.ac || !this.mode) return;
    const c = this.ac, t = c.currentTime + at;
    const s = c.createBufferSource(), b = c.createBiquadFilter(), g = c.createGain();
    s.buffer = this.noise;
    s.loop = true;
    b.type = type;
    b.frequency.value = f;
    b.Q.value = q;
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(b).connect(g).connect(this.out);
    s.start(t, Math.random() * 0.2);
    s.stop(t + dur + 0.02);
  },

  // 나무 윷가락이 바닥에 떨어지는 '딸그랑'
  clack(v = 1, at = 0) {
    const f = 700 + Math.random() * 700;
    this.tone('triangle', f * 1.4, f, 0.09, 0.35 * v, at);
    this.tone('square', f * 2.6, f * 1.8, 0.035, 0.06 * v, at);
    this.hiss(f * 2.2, 3, 0.06, 0.5 * v, at);
  },

  drum(v = 1, at = 0) {
    this.tone('sine', 150, 52, 0.5, 0.8 * v, at);
    this.hiss(300, 1, 0.08, 0.4 * v, at);
  },

  deok(v = 1, at = 0) {
    this.tone('triangle', 420, 300, 0.1, 0.3 * v, at);
    this.hiss(1900, 2, 0.09, 0.4 * v, at);
  },

  gong() {
    [1, 1.48, 2.09, 2.77, 3.6].forEach((k, i) => this.tone('sine', 138 * k, 133 * k, 2.6 - i * 0.35, 0.3 / (i + 1)));
  },

  pluck(f, v = 0.25, at = 0) {
    this.tone('triangle', f * 1.015, f, 1.1, v, at);
    this.tone('sine', f * 2.01, f * 2, 0.5, v * 0.4, at);
  },

  note(i) {
    const k = [1, 1.2, 4 / 3, 1.5, 1.8];
    return 220 * k[((i % 5) + 5) % 5] * 2 ** Math.floor(i / 5);
  },

  win() {
    [0, 2, 3, 5, 7, 8, 10].forEach((n, i) => this.pluck(this.note(n), 0.3, i * 0.13));
    [0, 0.26, 0.52, 0.78].forEach(a => this.drum(0.8, a));
    this.gong();
  },

  goal() {
    [4, 5, 7, 9].forEach((n, i) => this.pluck(this.note(n), 0.28, i * 0.08));
    this.tone('sine', 1320, 1980, 0.5, 0.08, 0.05);
  },

  select() {
    this.tone('triangle', 520, 680, 0.08, 0.12);
  },

  move() {
    this.tone('triangle', 300, 160, 0.11, 0.18);
  },

  capture() {
    this.tone('sawtooth', 220, 110, 0.3, 0.2);
    this.drum(0.9);
    [0, 2, 4].forEach((n, i) => this.pluck(this.note(n + 3), 0.22, 0.08 + i * 0.07));
  },

  stack() {
    this.pluck(this.note(4), 0.22);
    this.pluck(this.note(6), 0.2, 0.08);
  },

  discard() {
    this.deok(0.7);
    this.tone('triangle', 240, 140, 0.14, 0.14, 0.03);
  },

  skip() {
    this.pluck(this.note(5), 0.18, 0);
    this.pluck(this.note(3), 0.16, 0.12);
    this.tone('sine', 660, 440, 0.4, 0.06, 0.05);
  },

  // 특수 칸 효과음
  special(key) {
    if (key === 'heaven') {
      [0, 2, 4, 6, 8, 10].forEach((n, i) => this.pluck(this.note(n + 5), 0.2, i * 0.055));
      this.tone('sine', 1560, 2480, 0.7, 0.07, 0.1);
      this.tone('sine', 990, 1480, 0.5, 0.06, 0.25);
    } else if (key === 'underworld') {
      this.tone('sawtooth', 130, 38, 0.75, 0.22);
      this.tone('sine', 70, 34, 0.9, 0.3, 0.05);
      this.hiss(180, 1.2, 0.7, 0.25, 0, 'lowpass');
    } else if (key === 'wolmyeong') {
      this.pluck(this.note(7), 0.2);
      this.pluck(this.note(9), 0.16, 0.1);
      this.hiss(2400, 0.8, 0.6, 0.08, 0, 'bandpass');
      this.tone('sine', 880, 1320, 0.6, 0.05, 0.12);
    } else {
      this.hiss(620, 0.7, 0.7, 0.22, 0, 'bandpass');
      this.pluck(this.note(2), 0.2, 0.08);
      this.pluck(this.note(5), 0.18, 0.22);
    }
  },

  // 굿거리 12박 장단 — 소리 전체 모드에서만 아주 작게
  beat() {
    if (!this.ac || this.mode < 2 || document.hidden) return;
    const c = this.ac;
    if (this.next < c.currentTime) this.next = c.currentTime + 0.05;
    if (this.next - c.currentTime > 0.3) return;
    const e = 0.2, a = this.next - c.currentTime;
    [[0, 'D'], [2.7, 'k'], [3, 'k'], [5, 'K'], [6, 'd'], [7, 'k'], [9, 'K'], [10, 'k'], [11, 'k']].forEach(([n, x]) => {
      if (x !== 'k' && x !== 'd') this.drum(0.16, a + n * e);
      if (x !== 'K') this.deok(x === 'k' ? 0.07 : 0.14, a + n * e);
    });
    let m = 2 + Math.floor(Math.random() * 4);
    [0, 3, 5, 6, 9, 11].forEach(n => {
      if (Math.random() < 0.72) {
        m = Math.max(0, Math.min(9, m + Math.floor(Math.random() * 5) - 2));
        this.pluck(this.note(m), 0.055, a + n * e);
      }
    });
    this.next += 12 * e;
  },
};
