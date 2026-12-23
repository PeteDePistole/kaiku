// Kaiku – Miksaus ja toisto (toisto ja vienti käyttävät samaa polkua)
'use strict';

/* =========================================================
   Miksaus (toisto ja vienti käyttävät samaa polkua)
   ========================================================= */
function findSeg(segs, s) {
  let lo = 0, hi = segs.length - 1, r = segs.length;
  while (lo <= hi) { const m = (lo + hi) >> 1; if (segs[m].g + segs[m].len > s) { r = m; hi = m - 1; } else lo = m + 1; }
  return r;
}
function renderVoice(T, start, n, out, gain) {
  const F = 96, end = start + n, segs = T.segs; let i = findSeg(segs, start), pos = start;
  while (i < segs.length && pos < end) {
    const s = segs[i], from = pos - s.g, cnt = Math.min(end, s.g + s.len) - pos, k0 = gain * s.src.sc;
    const d = s.src.data, base = s.a + from, o = pos - start;
    for (let k = 0; k < cnt; k++) {
      const p = from + k; let v = d[base + k] * k0;
      if (s.fi && p < F) v *= p / F; else if (s.fo && s.len - p <= F) v *= (s.len - p) / F;
      out[o + k] += v;
    }
    pos += cnt; i++;
  }
}
function renderMusic(T, s0, n, L, R) {
  const m = S.entry.music; if (!m) return; const M = MUS.get(m.src); if (!M) return;
  const env = duckEnv(), vol = 0.5 * m.vol * m.vol, total = T.total, len = M.len;
  const fi = 2 * SR, fo = 3 * SR, lf = Math.round(0.03 * SR), EN = env.length;
  for (let k = 0; k < n; k++) {
    const g = s0 + k; if (g >= total) break;
    let mp = g;
    if (m.loop) mp = g % len; else if (g >= len) break;
    const fr = g / BUCKET, f0 = fr | 0, a = fr - f0;
    const e0 = f0 < EN ? env[f0] : 1, e1 = f0 + 1 < EN ? env[f0 + 1] : 1;
    let gg = vol * (e0 + (e1 - e0) * a);
    if (g < fi) gg *= g / fi;
    const rem = total - g; if (rem < fo) gg *= rem / fo;
    if (m.loop) { if (g >= len && mp < lf) gg *= mp / lf; if (len - mp < lf && rem > lf) gg *= (len - mp) / lf; }
    L[k] += M.L[mp] * gg; R[k] += M.R[mp] * gg;
  }
}
function soft(a, n) {
  for (let i = 0; i < n; i++) {
    const v = a[i];
    if (v > 0.9) a[i] = 0.9 + 0.1 * Math.tanh((v - 0.9) / 0.1);
    else if (v < -0.9) a[i] = -0.9 - 0.1 * Math.tanh((-v - 0.9) / 0.1);
  }
}
const voiceGain = () => S.entry.normalize ? stats().gain : 1;
const hasMusic = () => !!(S.entry.music && MUS.get(S.entry.music.src));
function mixBlock(T, s0, n, L, R, gain) {
  L.fill(0, 0, n); renderVoice(T, s0, n, L, gain);
  if (R) { R.set(L.subarray(0, n)); renderMusic(T, s0, n, L, R); soft(R, n); }
  soft(L, n);
}

/* =========================================================
   Toisto
   ========================================================= */
const Player = {
  nodes: [], playing: false, t0: 0, s0: 0, sched: 0, end: 0, timer: null, onEnd: null,
  start(fromS, toS, onEnd) {
    // Tasomittarin mikki pois: toisto kulkee järjestelmän valitsemaan ulostuloon.
    monStop();
    const A = ac(); A.resume && A.resume().catch(() => { });
    this.stop(true);
    const T = timeline(); if (!T.total) return;
    this.end = Math.min(toS != null ? toS : T.total, T.total);
    if (fromS >= this.end - 1) fromS = toS != null ? Math.max(0, this.end - 1) : 0;
    this.s0 = this.sched = Math.max(0, fromS);
    this.t0 = A.currentTime + 0.08; this.playing = true; this.onEnd = onEnd || null;
    this.gain = voiceGain(); this.T = T;
    this.pump(); this.timer = setInterval(() => this.pump(), 80);
    renderTransport(); loop();
  },
  pump() {
    if (!this.playing) return;
    const A = AC, played = this.s0 + Math.max(0, A.currentTime - this.t0) * SR;
    const blk = Math.round(SR * 0.5), T = this.T, music = hasMusic();
    while (this.sched < this.end && this.sched < played + SR * 2.5) {
      const n = Math.min(blk, this.end - this.sched);
      const buf = A.createBuffer(2, n, SR), L = buf.getChannelData(0), R = buf.getChannelData(1);
      if (music) mixBlock(T, this.sched, n, L, R, this.gain);
      else { mixBlock(T, this.sched, n, L, null, this.gain); R.set(L); }
      const src = A.createBufferSource(); src.buffer = buf; src.connect(A.destination);
      src.start(this.t0 + (this.sched - this.s0) / SR);
      src.onended = () => { const i = this.nodes.indexOf(src); if (i >= 0) this.nodes.splice(i, 1); };
      this.nodes.push(src); this.sched += n;
    }
    if (played >= this.end) { const cb = this.onEnd; this.stop(); S.pos = this.end / SR; if (cb) cb(); renderAll(); }
  },
  pos() { return this.playing ? Math.min(this.end, this.s0 + Math.max(0, AC.currentTime - this.t0) * SR) : null; },
  stop(silent) {
    clearInterval(this.timer); this.timer = null;
    this.nodes.forEach(n => { try { n.stop(); } catch (e) { } }); this.nodes = [];
    const was = this.playing; this.playing = false;
    if (was && !silent) { renderTransport(); monSoon(); }
  },
};
