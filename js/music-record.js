// Kaiku – Taustamusiikin äänitys ulkoisesta laitteesta
'use strict';

/* =========================================================
   Taustamusiikin äänitys ulkoisesta laitteesta (USB-C / 3,5 mm)
   ========================================================= */
const MR = { stream: null, inNode: null, node: null, sink: null, rec: false, L: [], R: [], n: 0, lvL: 0, lvR: 0, t0: 0, mr: null, mrParts: [], info: {}, label: '' };
const BUILTIN = /iphone|ipad|built-?in|sisäinen|sisäänrakennettu|internal|macbook|default|oletus|fake default/i;
function mrData(l, r) {
  let a = 0, b = 0;
  for (let i = 0; i < l.length; i++) { const x = l[i] < 0 ? -l[i] : l[i], y = r[i] < 0 ? -r[i] : r[i]; if (x > a) a = x; if (y > b) b = y; }
  MR.lvL = Math.max(a, MR.lvL * 0.86); MR.lvR = Math.max(b, MR.lvR * 0.86);
  if (MR.rec) { MR.L.push(l); MR.R.push(r); MR.n += l.length; }
}
function mrTeardown() {
  try { if (MR.mr && MR.mr.state !== 'inactive') MR.mr.stop(); } catch (e) { }
  try { if (MR.node) { if (MR.node.port) MR.node.port.onmessage = null; else MR.node.onaudioprocess = null; MR.node.disconnect(); } } catch (e) { }
  try { if (MR.inNode) MR.inNode.disconnect(); if (MR.sink) MR.sink.disconnect(); } catch (e) { }
  try { if (MR.stream) MR.stream.getTracks().forEach(t => t.stop()); } catch (e) { }
  if (MR.stream) releaseAudio();
  Object.assign(MR, { stream: null, inNode: null, node: null, sink: null, rec: false, lvL: 0, lvR: 0 });
}
async function mrOpen(deviceId) {
  mrTeardown();
  const A = ac();
  const stream = await navigator.mediaDevices.getUserMedia({ audio: {
    deviceId: deviceId ? { exact: deviceId } : undefined,
    echoCancellation: false, noiseSuppression: false, autoGainControl: false,
    channelCount: { ideal: 2 }, sampleRate: { ideal: 48000 }, sampleSize: { ideal: 24 },
  } });
  if (A.state !== 'running') { try { await A.resume(); } catch (e) { } }
  const inNode = A.createMediaStreamSource(stream), sink = A.createGain(); sink.gain.value = 0; sink.connect(A.destination);
  let node;
  try {
    await loadWorklet(A);
    node = new AudioWorkletNode(A, 'kaiku-capture2', { numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [1], channelCount: 2, channelCountMode: 'explicit', channelInterpretation: 'speakers' });
    node.port.onmessage = e => mrData(e.data[0], e.data[1]);
  } catch (e) {
    node = A.createScriptProcessor(4096, 2, 1);
    node.onaudioprocess = ev => { const b = ev.inputBuffer; mrData(new Float32Array(b.getChannelData(0)), new Float32Array(b.getChannelData(b.numberOfChannels > 1 ? 1 : 0))); };
  }
  inNode.connect(node); node.connect(sink);
  const tr = stream.getAudioTracks()[0];
  Object.assign(MR, { stream, inNode, node, sink, info: (tr && tr.getSettings && tr.getSettings()) || {}, label: (tr && tr.label) || '' });
}
async function openMusicRec() {
  if (S.recording || S.busy) return;
  Player.stop(); monStop(); renderTransport();
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) { micDialog(); return; }
  const A = ac(); if (A.resume) A.resume().catch(() => { });
  const sc = el('div', 'scrim'), sh = el('div', 'sheet'); sh.setAttribute('role', 'dialog'); sc.appendChild(sh); document.body.appendChild(sc);
  sh.innerHTML = `<div><h3>Äänitä taustamusiikki</h3><div class="sub">Kytke soitin, mikseri tai äänikortti USB-C:hen tai 3,5 mm -sovittimella ja soita musiikkia.</div></div>
    <div class="flabel">Tulolähde</div>
    <select class="sel" id="mrDev" aria-label="Tulolähde"><option>Haetaan laitteita…</option></select>
    <div class="lvl"><span>V</span><div class="bar"><i id="mrL"></i></div><span>O</span><div class="bar"><i id="mrR"></i></div></div>
    <div class="mr-clock" id="mrClock" hidden>0:00,0</div>
    <div class="note" id="mrInfo">Tarkista, että mittarit liikkuvat, kun musiikki soi.</div>
    <div class="acts"><button class="btn ghost" id="mrCancel">Peru</button><button class="btn primary" id="mrGo">${icon('plug', 18)}<span>Aloita äänitys</span></button></div>`;
  let raf = 0, closed = false, busy = false;
  const sel = $('#mrDev', sh), info = $('#mrInfo', sh), go = $('#mrGo', sh);
  const close = () => { if (closed) return; closed = true; cancelAnimationFrame(raf); mrTeardown(); sc.remove(); try { navigator.mediaDevices.ondevicechange = null; } catch (e) { } monSoon(); };
  sc.onclick = e => { if (e.target === sc && !MR.rec) close(); };
  $('#mrCancel', sh).onclick = close;
  const describe = () => {
    const ch = MR.info.channelCount, raw = !(MR.info.echoCancellation || MR.info.noiseSuppression || MR.info.autoGainControl);
    info.textContent = `Tallentuu ${String(Math.round(SR / 100) / 10).replace('.', ',')} kHz · 32-bit · ${ch === 1 ? 'mono (laite antaa yhden kanavan)' : 'stereo'} · ${raw ? 'raaka ääni' : 'käsitelty'}. Musiikki hiljenee puheen alla kuten muukin taustamusiikki.`;
  };
  async function fillDevices(keep) {
    let devs = [];
    try { devs = (await navigator.mediaDevices.enumerateDevices()).filter(d => d.kind === 'audioinput'); } catch (e) { }
    const cur = keep ? sel.value : (MR.info.deviceId || '');
    sel.innerHTML = '';
    devs.forEach((d, i) => { const o = el('option'); o.value = d.deviceId; o.textContent = d.label || ('Äänitulo ' + (i + 1)); sel.appendChild(o); });
    if (!devs.length) { const o = el('option'); o.value = ''; o.textContent = MR.label || 'Oletustulo'; sel.appendChild(o); }
    if (cur && devs.some(d => d.deviceId === cur)) sel.value = cur;
    return devs;
  }
  try { await mrOpen(null); } catch (e) { close(); micDialog(e); return; }
  if (closed) { mrTeardown(); return; }
  const devs = await fillDevices(false);
  const ext = devs.find(d => d.label && !BUILTIN.test(d.label) && d.deviceId !== 'default');
  if (ext && ext.deviceId !== MR.info.deviceId) { try { await mrOpen(ext.deviceId); sel.value = ext.deviceId; } catch (e) { } }
  describe();
  try { navigator.mediaDevices.ondevicechange = () => { if (!MR.rec) fillDevices(true); }; } catch (e) { }
  sel.onchange = async () => { if (MR.rec) return; try { await mrOpen(sel.value || null); describe(); } catch (e) { toast('Laitetta ei voitu avata'); } };
  const tick = () => {
    if (closed) return;
    const w = v => clamp((lin2db(v) + 54) / 54, 0, 1) * 100 + '%';
    $('#mrL', sh).style.width = w(MR.lvL); $('#mrR', sh).style.width = w(MR.lvR);
    if (MR.rec) { const s = fmt((performance.now() - MR.t0) / 1000, true); $('#mrClock', sh).textContent = s; }
    raf = requestAnimationFrame(tick);
  };
  tick();
  go.onclick = async () => {
    if (busy) return;
    if (!MR.rec) {
      if (!MR.stream) { try { await mrOpen(sel.value || null); describe(); } catch (e) { toast('Laitetta ei voitu avata'); return; } }
      Object.assign(MR, { L: [], R: [], n: 0, t0: performance.now(), mrParts: [], mr: null, rec: true });
      if (window.MediaRecorder) { try { let mr; try { mr = new MediaRecorder(MR.stream, { audioBitsPerSecond: 256000 }); } catch (e) { mr = new MediaRecorder(MR.stream); } mr.ondataavailable = e => { if (e.data && e.data.size) MR.mrParts.push(e.data); }; mr.start(1000); MR.mr = mr; } catch (e) { MR.mr = null; } }
      sel.disabled = true; $('#mrClock', sh).hidden = false; $('#mrCancel', sh).hidden = true;
      go.className = 'btn danger'; go.innerHTML = icon('check', 18) + '<span>Lopeta ja käytä taustana</span>';
      return;
    }
    busy = true; go.disabled = true; go.querySelector('span').textContent = 'Tallennetaan…';
    const ok = await mrFinish();
    busy = false;
    if (ok) close(); else { go.disabled = false; go.className = 'btn primary'; go.innerHTML = icon('plug', 18) + '<span>Aloita äänitys</span>'; sel.disabled = false; $('#mrClock', sh).hidden = true; $('#mrCancel', sh).hidden = false; }
  };
}
async function mrFinish() {
  const wall = (performance.now() - MR.t0) / 1000; MR.rec = false;
  const needBackup = MR.mr && MR.n / SR < wall * 0.5;
  let mrDone = Promise.resolve();
  if (MR.mr && MR.mr.state !== 'inactive') mrDone = new Promise(res => { const t = setTimeout(res, 1500); MR.mr.onstop = () => { clearTimeout(t); res(); }; try { MR.mr.stop(); } catch (e) { clearTimeout(t); res(); } });
  const join = (parts, n) => { const o = new Float32Array(n); let k = 0; for (const p of parts) { o.set(p.subarray(0, Math.min(p.length, n - k)), k); k += p.length; if (k >= n) break; } return o; };
  let L = join(MR.L, MR.n), R = join(MR.R, MR.n);
  MR.L = []; MR.R = [];
  if (needBackup) {
    try {
      await mrDone;
      if (MR.mrParts.length) {
        const buf = await withTimeout(decode(await new Blob(MR.mrParts, { type: (MR.mr && MR.mr.mimeType) || 'audio/mp4' }).arrayBuffer()), 10000 + wall * 100);
        if (buf.length > L.length) { L = new Float32Array(buf.getChannelData(0)); R = new Float32Array(buf.getChannelData(buf.numberOfChannels > 1 ? 1 : 0)); }
      }
    } catch (e) { console.warn('varatallenne', e); }
  }
  if (L.length < SR * 0.5) { toast(wall > 1.5 ? 'Laitteesta ei tullut ääntä – tarkista kytkentä ja tulolähde' : 'Äänitys oli liian lyhyt'); return false; }
  const id = uid(), name = 'Äänitetty: ' + (MR.label || 'ulkoinen laite');
  MUS.set(id, { L, R, len: L.length });
  if (S.dbOk) {
    try {
      await DB.put('sources', { id, kind: 'music-pcm', fmt: 'f32', ch: 2, sr: SR, length: L.length, name, done: true });
      const C = CHUNK();
      for (let i = 0, k = 0; i < L.length; i += C, k++) {
        const n = Math.min(C, L.length - i), il = new Float32Array(n * 2);
        for (let j = 0; j < n; j++) { il[2 * j] = L[i + j]; il[2 * j + 1] = R[i + j]; }
        await DB.put('chunks', { src: id, idx: k, buf: il.buffer });
      }
    } catch (e) { setSave('err'); }
  }
  edit(() => { S.entry.music = { src: id, name, vol: 0.55, duck: true, loop: true }; });
  toast('Taustamusiikki äänitetty · ' + fmt(L.length / SR));
  return true;
}
