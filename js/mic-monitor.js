// Kaiku – Mikin tasomittari levossa
'use strict';

/* =========================================================
   Mikkinapin tasomittari: näyttää myös äänitysten välillä, tuleeko mikrofonista ääntä.
   - Mikki avataan samalla valinnalla kuin äänityksessä (openMic), joten mittari kertoo juuri sen mikin tilan.
   - Kun äänitys alkaa, sama auki oleva mikki siirretään äänitykselle (monTake): ei uutta avausta eikä
     iOS:n äänisession vaihtoa, joten USB-mikki pysyy samana.
   - Toiston ja musiikin äänityksen ajaksi mikki suljetaan ja ääni vapautetaan (releaseAudio), jotta toisto
     noudattaa järjestelmän ulostulovalintaa. Kuuntelu jatkuu, kun ne loppuvat.
   - Mikki avataan vasta, kun lupa on jo saatu (ei kysytä lupaa yllättäen).
   ========================================================= */
const MON = { stream: null, src: null, an: null, sink: null, buf: null, timer: 0, soon: 0, gen: 0, opening: false, allowed: false, level: 0, heardAt: 0, t0: 0, label: '' };
const monPref = () => LS.get('kaiku.mon', '1') === '1';
function monWanted() {
  return monPref() && MON.allowed && !S.recording && !S.busy && !S.starting && !Player.playing && !MR.stream &&
    document.visibilityState === 'visible' && !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia);
}
function monSoon(ms) { clearTimeout(MON.soon); MON.soon = setTimeout(monStart, ms == null ? 300 : ms); }
async function monStart() {
  if (MON.stream || MON.opening || !monWanted()) return;
  MON.opening = true; const g = ++MON.gen;
  try {
    const settle = SETTLE_MS - (performance.now() - audioFreedAt);
    if (audioFreedAt && settle > 0) await sleep(settle);
    if (g !== MON.gen || !monWanted()) return;
    const s = await openMic(true);
    // Tilanne muuttui avauksen aikana (esim. äänitys tai toisto alkoi): suljetaan vain mikki, äänikontekstiin ei kosketa.
    if (g !== MON.gen || !monWanted()) { s.getTracks().forEach(t => t.stop()); return; }
    MON.stream = s; MON.label = trackLabel(s); if (MON.label) LS.set('kaiku.lastMic', MON.label);
    // Äänikonteksti luodaan vasta, kun mikki on auki (iOS, ks. startRec).
    closeAC(); const A = ac();
    if (A.state !== 'running') { try { await withTimeout(A.resume(), 1500); } catch (e) { } }
    if (g !== MON.gen || MON.stream !== s) return;
    const src = A.createMediaStreamSource(s), an = A.createAnalyser(), sink = A.createGain();
    an.fftSize = 2048; sink.gain.value = 0; src.connect(an); an.connect(sink); sink.connect(A.destination);
    Object.assign(MON, { src, an, sink, buf: new Float32Array(an.fftSize), level: 0, heardAt: 0, t0: performance.now() });
    const tr = s.getAudioTracks()[0];
    if (tr) tr.addEventListener('ended', () => { if (MON.stream === s) { monStop(); monSoon(1000); } });
    clearInterval(MON.timer); MON.timer = setInterval(monTick, 70);
  } catch (e) {
    // Lupa puuttuu tai mikki on varattu: mittaria ei näytetä.
  } finally { if (g === MON.gen) MON.opening = false; monPaint(); }
}
function monDetach() {
  clearInterval(MON.timer); MON.timer = 0; clearTimeout(MON.soon);
  try { if (MON.src) MON.src.disconnect(); if (MON.an) MON.an.disconnect(); if (MON.sink) MON.sink.disconnect(); } catch (e) { }
  const s = MON.stream;
  Object.assign(MON, { stream: null, src: null, an: null, sink: null, level: 0, opening: false });
  MON.gen++;
  return s;
}
// Sulje mikki ja vapauta ääni (toisto, musiikin äänitys, sivu taustalla).
function monStop() {
  const s = monDetach();
  if (s) { s.getTracks().forEach(t => t.stop()); releaseAudio(); }
  monPaint();
}
// Äänityksen alku: anna auki oleva mikki äänitykselle, jos siitä on juuri tullut ääntä.
function monTake() {
  const s = MON.stream, tr = s && s.getAudioTracks()[0];
  const ok = !!tr && tr.readyState === 'live' && !tr.muted && !!MON.an && !!AC && AC.state === 'running' && performance.now() - MON.heardAt < 1000;
  if (!ok) { monStop(); return null; }
  monDetach(); monPaint();
  return s;
}
function monTick() {
  const an = MON.an; if (!an) return;
  if (AC && AC.state === 'running') {
    an.getFloatTimeDomainData(MON.buf);
    let pk = 0; const b = MON.buf;
    for (let i = 0; i < b.length; i++) { const v = b[i] < 0 ? -b[i] : b[i]; if (v > pk) pk = v; }
    MON.level = Math.max(pk, MON.level * 0.8);
    if (pk > 1e-5) MON.heardAt = performance.now();
  } else MON.level = 0;
  monPaint();
}
function monPaint() {
  const b = $('#bMic'); if (!b) return;
  const now = performance.now(), live = !!MON.an, running = live && !!AC && AC.state === 'running';
  const db = lin2db(MON.level), f = running ? clamp((db + 60) / 60, 0, 1) : 0;
  const silent = running && now - MON.t0 > 1500 && now - MON.heardAt > 1500;
  b.classList.toggle('live', running);
  b.classList.toggle('sig', running && !silent && db > -50);
  b.classList.toggle('mute', silent);
  b.style.setProperty('--lv', f.toFixed(3));
  const t = silent ? 'Mikrofonista ei tule ääntä' + (MON.label ? ' (' + MON.label + ')' : '')
    : running ? 'Mikrofoni kuuluu' + (MON.label ? ': ' + MON.label : '') : 'Valitse mikrofoni';
  if (b.title !== t) { b.title = t; b.setAttribute('aria-label', t + ' – valitse mikrofoni'); }
  renderMicLine();
}
// Äänityksen aikana sama mittari näyttää äänitettävän tason (REC.level).
function recMicPaint() {
  const b = $('#bMic'); if (!b) return;
  const now = performance.now(), db = lin2db(REC.level || 0);
  const silent = !!REC.dead || (!REC.heard && now - REC.t0 > 1500);
  b.classList.add('live'); b.classList.toggle('sig', !silent && db > -50); b.classList.toggle('mute', silent);
  b.style.setProperty('--lv', (silent ? 0 : clamp((db + 54) / 54, 0, 1)).toFixed(3));
}
function monToggle() {
  const on = !monPref(); LS.set('kaiku.mon', on ? '1' : '0');
  if (on) { MON.allowed = true; monSoon(0); } else monStop();
  toast(on ? 'Mikin taso näkyy mikkinapissa' : 'Mikin tasomittari pois');
}
function monRestart() { monStop(); monSoon(); }
function bindMonitor() {
  // iOS: ilman kosketusta luotu äänikonteksti jää odottamaan; käynnistetään se seuraavasta napautuksesta.
  document.addEventListener('pointerup', () => { if (MON.an && AC && AC.state !== 'running' && AC.state !== 'closed') AC.resume().catch(() => { }); }, true);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') monSoon(500); else monStop(); });
  try { navigator.mediaDevices.addEventListener('devicechange', () => { if (MON.stream || MON.opening) monRestart(); }); } catch (e) { }
  // Lupa on jo annettu aiemmin: mittari voi käynnistyä heti.
  try {
    if (navigator.permissions && navigator.permissions.query) navigator.permissions.query({ name: 'microphone' })
      .then(p => { if (p.state === 'granted') { MON.allowed = true; monSoon(); } }).catch(() => { });
  } catch (e) { }
}
