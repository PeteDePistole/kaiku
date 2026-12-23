// Kaiku – Äänitys, mikrofonin valinta ja iOS-äänisessio
'use strict';

/* =========================================================
   Äänitys
   ========================================================= */
const WORKLET = `class KaikuCapture extends AudioWorkletProcessor{constructor(){super();this.b=new Float32Array(2048);this.n=0;}process(inputs){const i=inputs[0];if(i&&i[0]){const c=i[0];for(let k=0;k<c.length;k++){this.b[this.n++]=c[k];if(this.n===this.b.length){this.port.postMessage(this.b,[this.b.buffer]);this.b=new Float32Array(2048);this.n=0;}}}return true;}}registerProcessor('kaiku-capture',KaikuCapture);class KaikuCapture2 extends AudioWorkletProcessor{constructor(){super();this.l=new Float32Array(2048);this.r=new Float32Array(2048);this.n=0;}process(inputs){const i=inputs[0];if(i&&i[0]){const L=i[0],R=i[1]||i[0];for(let k=0;k<L.length;k++){this.l[this.n]=L[k];this.r[this.n++]=R[k];if(this.n===2048){this.port.postMessage([this.l,this.r],[this.l.buffer,this.r.buffer]);this.l=new Float32Array(2048);this.r=new Float32Array(2048);this.n=0;}}}return true;}}registerProcessor('kaiku-capture2',KaikuCapture2);`;
let workletP = null;
function loadWorklet(A) {
  if (!A.audioWorklet || typeof AudioWorkletNode === 'undefined') return Promise.reject(new Error('no worklet'));
  if (!workletP) workletP = A.audioWorklet.addModule(URL.createObjectURL(new Blob([WORKLET], { type: 'text/javascript' }))).catch(e => { workletP = null; throw e; });
  return workletP;
}
const REC = {};
// iOS: äänityksen aikana Safari pitää äänen "play-and-record"-tilassa, joka ohjaa toiston USB-laitteeseen.
// Äänitystilaan ei kosketa (muuten USB-mikki voi jäädä mykkänä). Vasta äänityksen jälkeen tila palautetaan
// automaattiseksi ja äänikonteksti suljetaan, jotta toisto noudattaa taas järjestelmän valintaa (Ohjauskeskus / AirPlay).
function setSession(t) { try { if (navigator.audioSession && navigator.audioSession.type !== t) navigator.audioSession.type = t; } catch (e) { } }
function closeAC() {
  const old = AC; if (!old) return;
  AC = null; workletP = null;
  try { old.onstatechange = null; const p = old.close(); if (p && p.catch) p.catch(() => { }); } catch (e) { }
}
// Milloin mikrofoni ja äänikonteksti viimeksi vapautettiin. iOS vaihtaa tämän jälkeen äänisessiota ja USB-laitteen
// reittiä vielä hetken; heti perään avattu mikki voi jäädä mykäksi tai avautua iPhonen omaan mikkiin.
let audioFreedAt = 0;
const SETTLE_MS = 900;
function releaseAudio() { setSession('auto'); closeAC(); audioFreedAt = performance.now(); }
// Mikrofonin valinta: käyttäjän valitsema laite, muuten automaattisesti USB-/ulkoinen mikki ensin.
const MIC_C = { echoCancellation: false, noiseSuppression: false, autoGainControl: false, channelCount: { ideal: 1 }, sampleRate: { ideal: 48000 }, sampleSize: { ideal: 24 } };
async function micList() { try { return (await navigator.mediaDevices.enumerateDevices()).filter(d => d.kind === 'audioinput'); } catch (e) { return []; } }
const isExternal = d => !!d.label && !BUILTIN.test(d.label) && d.deviceId !== 'default' && d.deviceId !== 'communications';
const trackDev = s => { try { const t = s.getAudioTracks()[0]; return { id: (t.getSettings() || {}).deviceId || '', label: t.label || '' }; } catch (e) { return { id: '', label: '' }; } };
// Avautuiko väärä laite? Vain varma tieto ratkaisee: raidan tunniste tai nimi vastaa jotakin
// toista listan mikkiä eikä pyydettyä. iOS ei aina kerro raidan laitetta samoin kuin laitelistassa,
// joten tuntematon tai puuttuva tieto tulkitaan oikeaksi laitteeksi.
const sameDev = (t, d) => (!!t.id && t.id === d.deviceId) || (!!t.label && t.label === d.label);
function onOther(s, d, devs) {
  const t = trackDev(s);
  if (sameDev(t, d)) return false;
  return devs.some(o => o.deviceId !== d.deviceId && o.deviceId !== 'default' && o.deviceId !== 'communications' && sameDev(t, o));
}
async function openMic(quiet) {
  const gum = id => withTimeout(navigator.mediaDevices.getUserMedia({ audio: Object.assign({}, MIC_C, id ? { deviceId: { exact: id } } : {}) }), 30000);
  // Avaa laite. Jos iOS antoi selvästi toisen mikin (USB-reitti ei vielä valmis), yritä kerran uudelleen.
  // Toisenkin yrityksen tulos käytetään joka tapauksessa – se on paras saatavilla oleva.
  const openOn = async (d, devs) => {
    let s = await gum(d.deviceId);
    if (!onOther(s, d, devs)) return s;
    s.getTracks().forEach(t => t.stop());
    await sleep(600);
    s = await gum(d.deviceId);
    if (onOther(s, d, devs) && !quiet) toast('Mikrofoni ' + (d.label || 'valittu') + ' ei vastannut – äänitetään: ' + (trackDev(s).label || 'oletusmikki'));
    return s;
  };
  const pref = LS.get('kaiku.mic', '');
  let devs = await micList();
  if (pref) {
    const prefDev = devs.find(d => d.deviceId === pref) || { deviceId: pref, label: '' };
    try { return await openOn(prefDev, devs); } catch (e) { if (e && e.name !== 'OverconstrainedError' && e.name !== 'NotFoundError') throw e; }
  }
  let ext = devs.find(isExternal);
  if (ext) { try { return await openOn(ext, devs); } catch (e) { if (e && e.name === 'NotAllowedError') throw e; } }
  const s = await gum(null);
  if (!devs.some(d => d.label)) {
    // Lupa saatiin vasta nyt, joten laitteiden nimet näkyvät vasta tässä: vaihda USB-mikkiin, jos sellainen on.
    devs = await micList(); ext = devs.find(isExternal);
    if (ext && !sameDev(trackDev(s), ext)) { try { const s2 = await openOn(ext, devs); s.getTracks().forEach(t => t.stop()); return s2; } catch (e) { } }
  }
  return s;
}
async function micMenu(anchor) {
  if (S.recording || S.busy) return;
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) { micDialog(); return; }
  let devs = await micList();
  if (!devs.some(d => d.label)) {
    try { monStop(); const s = await withTimeout(navigator.mediaDevices.getUserMedia({ audio: true }), 30000); s.getTracks().forEach(t => t.stop()); releaseAudio(); MON.allowed = true; devs = await micList(); monSoon(); }
    catch (e) { micDialog(e); return; }
  }
  const pref = LS.get('kaiku.mic', ''), list = devs.filter(d => d.deviceId !== 'default' && d.deviceId !== 'communications');
  const auto = !pref || !list.some(d => d.deviceId === pref);
  const items = [{ icon: auto ? 'check' : 'mic', label: 'Automaattinen (USB-mikki ensin)', fn: () => { LS.set('kaiku.mic', ''); LS.set('kaiku.micName', ''); toast('Mikrofoni: automaattinen'); monRestart(); } }];
  list.forEach((d, i) => items.push({ icon: !auto && d.deviceId === pref ? 'check' : 'mic', label: d.label || ('Mikrofoni ' + (i + 1)), fn: () => { LS.set('kaiku.mic', d.deviceId); LS.set('kaiku.micName', d.label || ''); toast('Mikrofoni: ' + (d.label || 'valittu')); monRestart(); } }));
  items.push({ icon: monPref() ? 'check' : 'mic', label: 'Näytä mikin taso napissa', fn: monToggle });
  menu(anchor, items);
}
function isFramed() { try { return window.self !== window.top; } catch (e) { return true; } }

async function startRec() {
  if (S.recording || S.busy) return;
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) { micDialog(); return; }
  S.busy = true; S.starting = true; S.stopPending = false; document.body.classList.add('rec-arming');
  // Tasomittarin auki oleva mikki käytetään suoraan, jos siitä tulee ääntä: ei uutta avausta eikä äänisession vaihtoa.
  let stream = monTake();
  try {
    if (!stream) {
      // Edellinen äänitys päättyi juuri (esim. uusi osio heti perään): annetaan iOS:n USB-reitin asettua ensin.
      const settle = SETTLE_MS - (performance.now() - audioFreedAt);
      if (audioFreedAt && settle > 0) await sleep(settle);
      // Paras laatu: ei kaiunpoistoa, kohinanvaimennusta eikä automaattista tasonsäätöä (ne käsittelevät ja kaventavat ääntä).
      stream = await openMic();
    }
    MON.allowed = true;
  } catch (e) { S.busy = false; S.starting = false; S.stopPending = false; document.body.classList.remove('rec-arming'); micDialog(e); return; }
  // Äänikonteksti luodaan vasta, kun mikrofoni on auki: iOS vaihtaa silloin äänisession (ja USB-mikin reitin),
  // ja sitä ennen luotu konteksti voi jäädä mykkänä. Tämä aiheutti tyhjän ensimmäisen äänityksen.
  // Aikarajat: iOS voi jättää lupaukset ikuisesti kesken, jolloin sovellus jäisi jumiin.
  Player.stop(); closeAC();
  const A = ac();
  try { await withTimeout(A.resume(), 1500); } catch (e) { }
  if (A.state !== 'running') { try { await withTimeout(A.resume(), 1500); } catch (e) { } }
  closeSilence(); S.sel = null; S.frozen = stats();
  const sec = cur(), id = uid();
  Object.keys(REC).forEach(k => delete REC[k]);
  Object.assign(REC, {
    stream, id, secId: sec.id, firstSecId: sec.id, before: snap(), len: 0, parts: [], cur: new Float32Array(CHUNK()), curN: 0, idx: 0,
    bN: 0, bPk: 0, bSq: 0, gP: new GrowF(), gR: new GrowF(), level: 0, startLocal: secDur(sec),
    t0: performance.now(), mrParts: [], mr: null,
    info: (() => { try { return stream.getAudioTracks()[0].getSettings() || {}; } catch (e) { return {}; } })(),
  });
  REC.label = trackLabel(stream); if (REC.label) LS.set('kaiku.lastMic', REC.label);
  startBackupRec(REC);
  const src = { id, len: 0, data: null, sc: 1, peaks: REC.gP.a, rms: REC.gR.a, nb: 0, live: true };
  SRC.set(id, src); REC.src = src;
  REC.clip = { src: id, in: 0, out: 0 }; sec.clips.push(REC.clip);
  if (S.dbOk) DB.put('sources', { id, kind: 'pcm', fmt: 'f32', sr: SR, length: 0, done: false, entryId: S.entry.id, secId: sec.id }).catch(() => setSave('err'));
  await buildCapture(A, REC);
  S.recording = true; S.busy = false; S.starting = false; document.body.classList.remove('rec-arming');
  watchCapture(id);
  document.body.classList.add('recording');
  setSave('rec'); recView(); renderAll(); loop();
  // Jos nappia painettiin uudelleen käynnistyksen aikana, pysäytetään heti.
  if (S.stopPending) { S.stopPending = false; setTimeout(stopRec, 0); }
  try { if (navigator.wakeLock) navigator.wakeLock.request('screen').then(w => { if (S.recording && REC.id === id) REC.wake = w; else w.release(); }).catch(() => { }); } catch (e) { }
  try { if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => { }); } catch (e) { }
}
const trackLabel = s => { try { return s.getAudioTracks()[0].label || ''; } catch (e) { return ''; } };
// Varmistus: Safari ei aina syötä mikrofonia Web Audioon (esim. äänisession vaihtuessa).
// MediaRecorder tallentaa rinnalla, ja sitä käytetään, jos Web Audio -kaappaus jää vajaaksi.
function startBackupRec(r) {
  r.mr = null; r.mrParts = [];
  if (!window.MediaRecorder) return;
  try {
    let mr; try { mr = new MediaRecorder(r.stream, { audioBitsPerSecond: 256000 }); } catch (e) { mr = new MediaRecorder(r.stream); }
    const parts = r.mrParts;
    mr.ondataavailable = e => { if (e.data && e.data.size) parts.push(e.data); };
    mr.start(1000); r.mr = mr;
  } catch (e) { r.mr = null; }
}
// Mikrofoni → kaappaus (AudioWorklet, varalla ScriptProcessor) → mykkä ulostulo, joka pitää graafin käynnissä.
async function buildCapture(A, r) {
  const inNode = A.createMediaStreamSource(r.stream);
  const sink = A.createGain(); sink.gain.value = 0; sink.connect(A.destination);
  r.inNode = inNode; r.sink = sink;
  try {
    if (!A.audioWorklet || typeof AudioWorkletNode === 'undefined') throw new Error('no worklet');
    await withTimeout(loadWorklet(A), 4000);
    const w = new AudioWorkletNode(A, 'kaiku-capture', { numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [1], channelCount: 1, channelCountMode: 'explicit' });
    w.port.onmessage = e => onData(e.data);
    inNode.connect(w); w.connect(sink); r.proc = w;
  } catch (e) {
    workletP = null;
    const sp = A.createScriptProcessor(4096, 1, 1);
    sp.onaudioprocess = ev => onData(new Float32Array(ev.inputBuffer.getChannelData(0)));
    inNode.connect(sp); sp.connect(sink); r.proc = sp;
  }
  const s = r.stream;
  s.getAudioTracks().forEach(t => t.addEventListener('ended', () => { if (S.recording && REC.stream === s && !REC.healing) stopRec(); }));
  A.onstatechange = () => { if (S.recording && A.state !== 'running' && A.state !== 'closed') A.resume().catch(() => { }); };
  r.armedAt = performance.now(); r.lastData = 0;
}
function detachCapture(r) {
  try { if (r.proc) { if (r.proc.port) r.proc.port.onmessage = null; else r.proc.onaudioprocess = null; } } catch (e) { }
  try { r.inNode && r.inNode.disconnect(); } catch (e) { }
  try { r.proc && r.proc.disconnect(); } catch (e) { }
  try { r.sink && r.sink.disconnect(); } catch (e) { }
}
// Vahtikoira: iOS jättää välillä mikrofonin syötteen tulematta, vaikka äänitys näyttää käynnistyneen
// (ei näytteitä lainkaan tai pelkkiä digitaalisia nollia). Silloin mikki ja äänikonteksti avataan
// automaattisesti uudelleen – sama, mitä sovelluksen uudelleenkäynnistys teki käsin.
const HEAL_MAX = 3;
function captureDead(r, now) {
  const since = now - r.armedAt;
  if (since < 1300) return '';
  if (!r.lastData) return 'ei näytteitä';
  if (now - r.lastData > 1500) return 'syöte katkesi';
  if (r.zeroRun >= SR * 1.5) return 'pelkkää hiljaisuutta';
  try { const t = r.stream.getAudioTracks()[0]; if (t && t.muted) { r.mutedSince = r.mutedSince || now; if (now - r.mutedSince > 1500) return 'mikki mykistetty'; } else r.mutedSince = 0; } catch (e) { }
  return '';
}
function watchCapture(id) {
  const tick = () => {
    const r = REC;
    if (!S.recording || r.stopping || r.id !== id) return;
    if (!r.healing) {
      const why = captureDead(r, performance.now());
      if (why) {
        if (!r.len) r.dead = true; // kello kulkee seinäkellon mukaan, kunnes ääntä tulee
        if ((r.heals || 0) < HEAL_MAX) healCapture(why);
        else if (!r.deadWarned) { r.deadWarned = true; toast('Mikrofonista ei tule ääntä. Pysäytä äänitys ja kokeile uudelleen.'); }
      }
    }
    setTimeout(tick, 400);
  };
  setTimeout(tick, 400);
}
async function healCapture(why) {
  const r = REC, id = r.id;
  r.healing = true; r.heals = (r.heals || 0) + 1;
  console.warn('Kaiku: mikrofonin syöte puuttuu (' + why + '), avataan uudelleen · yritys ' + r.heals);
  const alive = () => S.recording && !r.stopping && REC.id === id;
  try {
    detachCapture(r);
    try { if (r.mr && r.mr.state !== 'inactive') { r.mr.ondataavailable = null; r.mr.stop(); } } catch (e) { }
    try { r.stream.getTracks().forEach(t => t.stop()); } catch (e) { }
    closeAC();
    const stream = await openMic();
    if (!alive()) { stream.getTracks().forEach(t => t.stop()); return; }
    r.stream = stream; r.label = trackLabel(stream);
    try { r.info = stream.getAudioTracks()[0].getSettings() || {}; } catch (e) { }
    const A = ac();
    try { await withTimeout(A.resume(), 1500); } catch (e) { }
    if (A.state !== 'running') { try { await withTimeout(A.resume(), 1500); } catch (e) { } }
    if (!alive()) return;
    startBackupRec(r);
    await buildCapture(A, r);
    r.zeroRun = 0; r.mutedSince = 0;
    if (!r.len) r.t0 = performance.now(); // mitään ei ole vielä tallentunut: kello alkaa alusta
  } catch (e) {
    console.warn('Kaiku: mikrofonin uudelleenavaus epäonnistui', e);
    r.armedAt = performance.now(); r.lastData = 0;
  } finally { r.healing = false; }
}
function flushChunk(final) {
  const r = REC; if (!r.curN) return;
  const part = r.curN === r.cur.length ? r.cur : r.cur.slice(0, r.curN);
  r.parts.push(part);
  if (S.dbOk) DB.put('chunks', { src: r.id, idx: r.idx, buf: part.buffer.slice(0) }).catch(() => setSave('err'));
  r.idx++;
  if (!final) { r.cur = new Float32Array(CHUNK()); r.curN = 0; }
}
function onData(f) {
  const r = REC; if (!S.recording || r.stopping) return;
  let lv = 0;
  for (let i = 0; i < f.length; i++) {
    let v = f[i]; v = v < -1 ? -1 : v > 1 ? 1 : v;
    r.cur[r.curN++] = v;
    const a = v < 0 ? -v : v; if (a > r.bPk) r.bPk = a; if (a > lv) lv = a;
    r.bSq += v * v;
    if (++r.bN === BUCKET) { r.gP.push(r.bPk); r.gR.push(Math.sqrt(r.bSq / BUCKET)); r.bPk = 0; r.bSq = 0; r.bN = 0; }
    if (r.curN === r.cur.length) flushChunk();
  }
  r.len += f.length;
  r.lastData = performance.now();
  // Digitaaliset nollat ennen ensimmäistä oikeaa näytettä = mikrofoni ei oikeasti syötä ääntä.
  if (lv > 1e-7) { r.heard = true; r.zeroRun = 0; r.dead = false; } else if (!r.heard) r.zeroRun = (r.zeroRun || 0) + f.length;
  r.level = Math.max(lv, r.level * 0.85);
  const s = r.src; s.len = r.len; s.nb = r.gP.n; s.peaks = r.gP.a; s.rms = r.gR.a;
  r.clip.out = r.len / SR; S.ver++;
}
function withTimeout(p, ms) { return Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error('aikakatkaisu')), ms))]); }
// Äänityksen aikana: jatka samaa äänitystä uuteen osioon. Mikkiin ja kaappaukseen ei kosketa,
// vaan nykyinen leike päätetään tähän ja uusi leike samasta lähteestä alkaa uudessa osiossa.
function recSplit() {
  const r = REC; if (!S.recording || r.stopping) return;
  const t = r.len / SR; if (t - r.clip.in < 0.5) return;   // ei tyhjiä osioita (esim. tuplanapautus)
  r.clip.out = t;
  const prev = S.entry.sections.find(s => s.id === r.secId) || cur();
  const ns = newSection((prev.hue + 1) % HUES.length);
  insertAfter(prev, ns);
  r.clip = { src: r.id, in: t, out: t }; ns.clips.push(r.clip);
  (r.newSecs = r.newSecs || []).push(ns.id);
  r.secId = ns.id; r.startLocal = 0; S.secId = ns.id; S.ver++;
  recView(); renderAll();
  toast('Äänitys jatkuu osioon ' + ns.name);
}
async function stopRec() {
  const r = REC; if (!S.recording || r.stopping) return;
  // 1) Pysäytä heti: painallus näkyy välittömästi, mikrofoni sammuu ja uusia näytteitä ei enää oteta.
  r.stopping = true;
  const wall = (performance.now() - r.t0) / 1000;
  S.recording = false; S.busy = true;
  document.body.classList.remove('recording');
  detachCapture(r);
  const needBackup = r.mr && r.len / SR < wall * 0.5;
  let mrDone = Promise.resolve();
  if (r.mr && r.mr.state !== 'inactive') {
    mrDone = new Promise(res => { const t = setTimeout(res, 1500); r.mr.onstop = () => { clearTimeout(t); res(); }; try { r.mr.stop(); } catch (e) { clearTimeout(t); res(); } });
  }
  try { r.stream.getTracks().forEach(t => t.stop()); } catch (e) { }
  releaseAudio();
  try { if (r.wake) r.wake.release(); } catch (e) { }
  setSave('saving');
  const slow = setTimeout(() => showLoading('Tallennetaan äänitystä…'), 400);
  if (r.bN) { r.gP.push(r.bPk); r.gR.push(Math.sqrt(r.bSq / r.bN)); r.bN = 0; }
  flushChunk(true);
  let data = new Float32Array(r.len); let o = 0;
  for (const p of r.parts) { data.set(p.subarray(0, Math.min(p.length, r.len - o)), o); o += p.length; if (o >= r.len) break; }
  const s = r.src; s.data = data; s.len = r.len; s.nb = r.gP.n; s.peaks = r.gP.a.slice(0, r.gP.n); s.rms = r.gR.a.slice(0, r.gR.n); s.live = false;
  r.clip.out = r.len / SR;
  renderTransport(); drawAll();
  // 2) Varatallenne vain, jos Web Audio -kaappaus jäi selvästi vajaaksi (Safarin äänisessio-ongelma).
  let usedBackup = false;
  if (needBackup) {
    try {
      await mrDone;
      if (r.mrParts.length) {
        const ab = await new Blob(r.mrParts, { type: (r.mr && r.mr.mimeType) || 'audio/mp4' }).arrayBuffer();
        const buf = await withTimeout(decode(ab), 10000 + wall * 100);
        const n = buf.length, ch = buf.numberOfChannels, mono = new Float32Array(n);
        for (let c = 0; c < ch; c++) { const d = buf.getChannelData(c); for (let i = 0; i < n; i++) mono[i] += d[i] / ch; }
        if (n > r.len) {
          data = mono; const a = analyze(data);
          Object.assign(s, { data, sc: 1, len: data.length, peaks: a.peaks, rms: a.rms, nb: a.nb }); r.len = data.length; usedBackup = true;
          r.clip.out = r.len / SR;
          if (S.dbOk) { try { await DB.delChunks(r.id); await storePCM(r.id, data, { entryId: S.entry.id, secId: r.secId }); } catch (e) { setSave('err'); } }
        }
      }
    } catch (e) { console.warn('varatallenne', e); }
  }
  clearTimeout(slow); showLoading(false); S.busy = false;
  monSoon();
  const sec = S.entry.sections.find(x => x.id === r.secId);
  // Hylätään myös äänitys, jossa ei ollut yhtään oikeaa näytettä (pelkkiä digitaalisia nollia).
  if (r.len < SR * 0.3 || (!r.heard && !usedBackup)) {
    // Poista äänityksen kaikki leikkeet ja sen aikana luodut osiot.
    for (const x of S.entry.sections) x.clips = x.clips.filter(c => c.src !== r.id);
    if (r.newSecs) { S.entry.sections = S.entry.sections.filter(x => !r.newSecs.includes(x.id) || x.clips.length); if (!S.entry.sections.some(x => x.id === S.secId)) S.secId = r.firstSecId; }
    if (wall > 1.5) dialog({ title: 'Mikrofonista ei tullut ääntä', body: 'Äänitys käynnistyi, mutta Safari ei antanut mikrofonin ääntä sivulle. Kokeile: sulje muut ääntä käyttävät sovellukset, lataa sivu uudelleen ja paina ● uudelleen. Jos käytät Koti-valikon kuvaketta, kokeile myös suoraan Safarissa.\n\nTekninen tieto: ääni ' + (AC ? AC.state : '-') + ' · varatallenne ' + (r.mr ? (r.mrParts.length + ' palaa') : 'ei tuettu') + ' · ' + Math.round(wall) + ' s' });
    else toast('Äänitys oli liian lyhyt eikä sitä tallennettu');
    if (S.dbOk) { DB.del('sources', r.id).catch(() => { }); DB.delChunks(r.id).catch(() => { }); }
    S.ver++; setSave('saved'); S.view.fit = true; fitView(); renderAll(); return;
  }
  if (S.dbOk && !usedBackup) { try { await DB.put('sources', { id: r.id, kind: 'pcm', fmt: 'f32', sr: SR, length: r.len, done: true, entryId: S.entry.id, secId: r.secId }); } catch (e) { setSave('err'); } }
  S.hist.past.push(r.before); S.hist.future = [];
  S.view.fit = true;
  changed();
  toast('Äänitys tallennettu · ' + fmt(r.len / SR));
}
function recView() {
  const sec = cur(), D = secDur(sec), W = 30;
  S.view.fit = true;
  if (D <= W * 0.82) S.view = { t0: 0, span: W, fit: true };
  else S.view = { t0: D - W * 0.82, span: W, fit: true };
}
