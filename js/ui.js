// Kaiku – Käyttöliittymä: näkymä, renderöinti, toiminnot ja tauot
'use strict';

/* =========================================================
   Näkymä: aaltomuodon zoomaus
   ========================================================= */
const PAD = 16; let DPR = Math.min(window.devicePixelRatio || 1, 3);
function fitView() { const D = secDur(cur()); S.view = { t0: 0, span: Math.max(D, 1), fit: true }; }
function clampView() {
  const D = secDur(cur()), v = S.view;
  v.span = clamp(v.span, 0.4, Math.max(D, 1));
  v.t0 = clamp(v.t0, 0, Math.max(0, D - v.span));
  if (v.span >= Math.max(D, 1) - 1e-6) { v.fit = true; v.t0 = 0; }
}
function zoomAt(f, tc) {
  const v = S.view, D = secDur(cur()); if (D <= 0) return;
  if (tc == null) { const local = S.pos - secOffset(cur().id); tc = (local >= v.t0 && local <= v.t0 + v.span) ? local : v.t0 + v.span / 2; }
  const ns = clamp(v.span * f, 0.4, Math.max(D, 1)), r = (tc - v.t0) / v.span;
  S.view = { t0: tc - r * ns, span: ns, fit: false }; clampView(); drawAll(); renderZoom();
}

/* =========================================================
   Käyttöliittymä
   ========================================================= */
function renderAll() { if (!S.entry) return; renderRail(); renderSecHead(); renderTools(); renderTransport(); renderTop(); renderZoom(); drawAll(); }
function renderTop() {
  $('#bUndo').disabled = !S.hist.past.length || S.recording;
  $('#bRedo').disabled = !S.hist.future.length || S.recording;
  $('#bExport').disabled = epDur() <= 0 || S.recording;
}
function renderRail() {
  const e = S.entry, created = new Date(e.created);
  $('#eDate').textContent = cap(fiWd.format(created)) + ' ' + fiDay.format(created) + ' · klo ' + fiTime.format(created);
  const ti = $('#eTitle'); if (document.activeElement !== ti) ti.value = e.title || ''; fitTitle();
  const n = e.sections.length;
  $('#secCount').textContent = '';
  const list = $('#secList'); list.innerHTML = '';
  e.sections.forEach((s, i) => {
    const li = el('li', 'sec' + (s.id === S.secId ? ' on' : '') + (S.recording && REC.secId === s.id ? ' live' : ''));
    li.style.setProperty('--hue', HUES[s.hue]);
    li.innerHTML = `<i class="pill"></i><button class="go"><span class="nm"></span><span class="dur">${fmt(secDur(s))}</span></button><button class="icon-btn more" aria-label="Osion toiminnot">${icon('more', 20)}</button>`;
    li.querySelector('.nm').textContent = s.name;
    li.querySelector('.go').setAttribute('aria-label', `${s.name}, ${fmt(secDur(s))}`);
    li.querySelector('.go').onclick = () => { selectSection(s.id, true); closeRailNarrow(); };
    li.querySelector('.more').onclick = ev => secMenu(ev.currentTarget, s, i);
    list.appendChild(li);
  });
  const on = list.querySelector('.on'); if (on && on.scrollIntoView) on.scrollIntoView({ block: 'nearest' });
  renderMusicCard();
}
function fitTitle() { const ti = $('#eTitle'); ti.style.height = 'auto'; ti.style.height = Math.min(ti.scrollHeight, 64) + 'px'; }
function renderMusicCard() {
  const box = $('#music'), m = S.entry.music;
  if (!m) {
    box.className = 'music none';
    box.innerHTML = `<div class="top"><span class="ic">${icon('music', 18)}</span><div class="nm"><b>Taustamusiikki</b><span>Väistää puhetta automaattisesti</span></div></div>
      <div class="toggles"><button class="tg solid" id="mFile">Valitse kappale</button><button class="tg line-in" id="mLine" title="Äänitä ulkoisesta laitteesta (USB-C / 3,5 mm)" aria-label="Äänitä taustamusiikki ulkoisesta laitteesta">${icon('plug', 15)}<span>Äänitä</span></button></div>`;
    $('#mLine').onclick = openMusicRec;
    $('#mFile').onclick = () => $('#fMusic').click();
    return;
  }
  box.className = 'music';
  const missing = !MUS.get(m.src);
  box.innerHTML = `<div class="top"><span class="ic">${icon('music', 18)}</span><div class="nm"><b></b><span>${missing ? 'Ladataan…' : 'Pehmeä alku ja loppu'}</span></div><button class="icon-btn x" id="mDel" aria-label="Poista taustamusiikki">${icon('x', 18)}</button></div>
    <div class="vol">${icon('vol', 18)}<input type="range" id="mVol" min="0" max="1" step="0.01" aria-label="Musiikin voimakkuus"></div>
    <div class="toggles"><button class="tg${m.duck ? ' on' : ''}" id="mDuck" aria-pressed="${m.duck}" title="Musiikki hiljenee aina, kun puhut">Väistää puhetta</button><button class="tg${m.loop ? ' on' : ''}" id="mLoop" aria-pressed="${m.loop}" title="Kappale alkaa alusta, kunnes nauhoitus loppuu">Toistuu</button></div>`;
  box.querySelector('.nm b').textContent = m.name;
  const r = $('#mVol'); r.value = m.vol; r.style.setProperty('--fill', (m.vol * 100) + '%');
  let before = null;
  r.oninput = () => { if (!before) before = snap(); m.vol = +r.value; r.style.setProperty('--fill', (m.vol * 100) + '%'); drawAll(); };
  r.onchange = () => { if (before && before !== snap()) { S.hist.past.push(before); S.hist.future = []; scheduleSave(); renderTop(); } before = null; if (Player.playing) Player.start(Math.round(S.pos * SR)); };
  $('#mDuck').onclick = () => edit(() => { m.duck = !m.duck; });
  $('#mLoop').onclick = () => edit(() => { m.loop = !m.loop; });
  $('#mDel').onclick = () => { edit(() => { S.entry.music = null; }); toast('Taustamusiikki poistettu', { label: 'Kumoa', fn: undo }); };
}
function renderSecHead() {
  const s = cur(); $('#secHead').style.setProperty('--hue', HUES[s.hue]);
  const n = $('#shName'); if (document.activeElement !== n) n.value = s.name;
  n.style.width = (Math.max(3, n.value.length) + 1.5) + 'ch';
  const i = S.entry.sections.indexOf(s) + 1;
  $('#shDur').textContent = `${fmt(secDur(s))} · osio ${i}/${S.entry.sections.length}`;
}
function renderZoom() {
  if (!$('#zIn')) return;
  const D = secDur(cur());
  $('#zIn').disabled = D <= 0 || S.view.span <= 0.45;
  $('#zOut').disabled = $('#zFit').disabled = D <= 0 || S.view.fit;
}
const tb = (ic, label, id, cls = '', dis = false) => `<button class="btn ${cls}" id="${id}"${dis ? ' disabled' : ''}>${icon(ic, 19)}<span>${label}</span></button>`;
function renderTools() {
  const t = $('#tools');
  if (S.sil) { renderSilence(t); return; }
  if (S.nr) { renderNoise(t); return; }
  const sec = cur(), D = secDur(sec), local = S.pos - secOffset(sec.id);
  if (S.sel) {
    const len = S.sel.b - S.sel.a;
    t.innerHTML = tb('listen', 'Kuuntele', 'tListen') + tb('trash', 'Poista', 'tDel', 'danger') + tb('crop', 'Rajaa', 'tCrop') + tb('extract', 'Omaksi osioksi', 'tExt')
      + `<span class="spacer"></span><span class="selinfo">${fmt(len, true)} valittu</span><button class="btn ghost icon-only" id="tClr" aria-label="Poista valinta">${icon('x', 19)}</button>`;
    $('#tListen').onclick = listenSel; $('#tDel').onclick = deleteSel; $('#tCrop').onclick = cropSel; $('#tExt').onclick = extractSel;
    $('#tClr').onclick = () => { S.sel = null; renderTools(); drawWave(); };
  } else {
    const canSplit = local > 0.15 && local < D - 0.15;
    t.innerHTML = '<div class="tgrid">' + tb('silence', 'Poista tauot', 'tSil', '', D <= 0) + tb('split', 'Jaa tästä', 'tSplit', '', !canSplit) + '</div>';
    $('#tSil').onclick = openSilence; $('#tSplit').onclick = splitAt;
  }
}
function renderSilence(t) {
  const o = S.sil, secs = o.scope === 'all' ? S.entry.sections : [cur()];
  let cnt = 0, tot = 0; for (const s of secs) for (const [a, b] of detectSilence(s, o)) { cnt++; tot += b - a; }
  const seg = (id, vals, v) => `<div class="seg" id="${id}" role="group">${vals.map(([x, l]) => `<button data-v="${x}" class="${String(x) === String(v) ? 'on' : ''}">${l}</button>`).join('')}</div>`;
  t.innerHTML = `<div class="panel">
    <div class="row"><span class="ptitle">Poista tauot</span>${seg('sScope', [['sec', 'Tämä osio'], ['all', 'Koko nauhoitus']], o.scope)}<span class="spacer"></span>
      <span class="sum">${cnt ? `Löytyi <b>${plural(cnt, 'tauko', 'taukoa')}</b> · lyhenee ${fmt(tot, true)}` : 'Ei poistettavia taukoja näillä asetuksilla'}</span></div>
    <div class="row"><span class="grp"><span class="lbl">Tauot yli</span>${seg('sMin', [[0.5, '0,5 s'], [1, '1 s'], [2, '2 s']], o.min)}</span>
      <span class="grp"><span class="lbl">Jätä väliin</span>${seg('sKeep', [[0.15, 'Lyhyt'], [0.4, 'Luonteva'], [0.8, 'Pitkä']], o.keep)}</span>
      <span class="grp"><span class="lbl">Herkkyys</span><input type="range" id="sSens" min="-10" max="10" step="1" aria-label="Herkkyys"></span>
      <span class="spacer"></span><button class="btn ghost" id="sClose">Sulje</button><button class="btn danger" id="sApply"${cnt ? '' : ' disabled'}>${icon('silence', 19)}<span>Poista ${cnt || ''}</span></button></div></div>`;
  const bindSeg = (id, key, num) => t.querySelectorAll('#' + id + ' button').forEach(b => b.onclick = () => { o[key] = num ? +b.dataset.v : b.dataset.v; renderTools(); drawAll(); });
  bindSeg('sScope', 'scope', false); bindSeg('sMin', 'min', true); bindSeg('sKeep', 'keep', true);
  const r = $('#sSens'); r.value = o.sens; r.style.setProperty('--fill', ((o.sens + 10) * 5) + '%');
  r.oninput = () => { o.sens = +r.value; r.style.setProperty('--fill', ((o.sens + 10) * 5) + '%'); drawAll(); const sum = t.querySelector('.sum'); let c = 0, tt = 0; for (const s of secs) for (const [a, b] of detectSilence(s, o)) { c++; tt += b - a; } sum.innerHTML = c ? `Löytyi <b>${plural(c, 'tauko', 'taukoa')}</b> · lyhenee ${fmt(tt, true)}` : 'Ei poistettavia taukoja näillä asetuksilla'; $('#sApply').disabled = !c; $('#sApply span').textContent = 'Poista ' + (c || ''); };
  r.onchange = () => renderTools();
  $('#sClose').onclick = closeSilence; $('#sApply').onclick = applySilence;
}
function renderTransport() {
  const p = Player.playing;
  const bp = $('#bPlay'); bp.innerHTML = icon(p ? 'pause' : 'play', 28); bp.setAttribute('aria-label', p ? 'Pysäytä' : 'Toista');
  bp.disabled = S.recording || epDur() <= 0;
  const sec = S.recording ? S.entry.sections.find(s => s.id === REC.secId) : cur();
  $('#bRec').setAttribute('aria-label', S.recording ? 'Lopeta äänitys' : 'Aloita äänitys osioon ' + (sec ? sec.name : ''));
  $('#meter').hidden = !S.recording;
  renderClock();
}
// Kellon alla: mikrofoni, jolla äänitetään tai äänitettäisiin.
function micLine() {
  if (S.recording) return { t: REC.label || 'Mikrofoni', c: '' };
  if (MON.an) {
    const b = $('#bMic'), mute = b && b.classList.contains('mute');
    return { t: (MON.label || 'Mikrofoni') + (mute ? ' · ei ääntä' : ''), c: mute ? 'mute' : (b && b.classList.contains('sig') ? 'sig' : '') };
  }
  const pref = LS.get('kaiku.mic', '');
  if (pref) return { t: LS.get('kaiku.micName', '') || 'Valittu mikrofoni', c: '' };
  const last = LS.get('kaiku.lastMic', '');
  return { t: 'Automaattinen' + (last ? ' · ' + last : ' (USB-mikki ensin)'), c: '' };
}
let micLineKey = '';
function renderMicLine() {
  const m = $('#cM'); if (!m) return;
  const L = micLine(), k = L.t + '|' + L.c; if (k === micLineKey) return; micLineKey = k;
  m.className = 's mic' + (L.c ? ' ' + L.c : '');
  m.innerHTML = icon('mic', 13) + '<span>' + esc(L.t) + '</span>'; m.title = L.t;
}
function renderClock() {
  const t = S.recording ? (REC.dead ? (performance.now() - REC.t0) / 1000 : REC.len / SR) : S.pos, s = fmt(t, true), i = s.lastIndexOf(',');
  $('#cT').innerHTML = esc(s.slice(0, i)) + '<small>' + esc(s.slice(i)) + '</small>';
  if (S.recording) {
    const sec = S.entry.sections.find(x => x.id === REC.secId);
    const inf = REC.info || {}, raw = !(inf.echoCancellation || inf.noiseSuppression || inf.autoGainControl);
    $('#cS').textContent = 'Äänitetään · ' + (sec ? sec.name : '') + ' · ' + String(Math.round(SR / 100) / 10).replace('.', ',') + ' kHz · 32-bit · ' + (raw ? 'raaka ääni' : 'käsitelty');
    $('#meterI').style.width = clamp((lin2db(REC.level) + 54) / 54, 0, 1) * 100 + '%';
  } else {
    const T = epDur(), sec = cur();
    $('#cS').textContent = T > 0 ? `/ ${fmt(T)} · ${sec.name}` : '';
  }
  renderMicLine();
}

/* ---- toiminnot ---- */
function selectSection(id, seek) {
  if (S.recording) return;
  const changedSec = S.secId !== id; S.secId = id;
  if (changedSec) { S.sel = null; fitView(); }
  if (seek) {
    const off = secOffset(id), local = S.pos - off;
    if (local < 0 || local >= secDur(cur()) - 0.01) S.pos = off;
    if (Player.playing) Player.start(Math.round(S.pos * SR));
  }
  renderAll();
}
function addSection() {
  const sec = cur(); let ns;
  edit(() => { ns = newSection(); insertAfter(sec, ns); S.secId = ns.id; });
  S.sel = null; S.pos = secOffset(ns.id); fitView(); renderAll();
  toast('Uusi osio valmiina – paina ● äänittääksesi');
}
function splitAt() {
  const sec = cur(), off = secOffset(sec.id), local = S.pos - off, D = secDur(sec);
  if (!(local > 0.05 && local < D - 0.05)) return;
  edit(() => {
    const right = newSection(); right.clips = clone(sec.clips);
    cutRange(right, 0, local); cutRange(sec, local, D);
    insertAfter(sec, right); S.secId = right.id;
  });
  fitView(); renderAll();
  toast('Osio jaettu kahtia', { label: 'Kumoa', fn: undo });
}
function listenSel() {
  const off = secOffset(cur().id), { a, b } = S.sel;
  S.pos = off + a; Player.start(Math.round((off + a) * SR), Math.round((off + b) * SR), () => { S.pos = off + a; renderAll(); });
}
function deleteSel() {
  const sec = cur(), { a, b } = S.sel, off = secOffset(sec.id);
  edit(() => cutRange(sec, a, b));
  S.sel = null; S.pos = off + a; renderAll();
  toast(`Poistettu ${fmt(b - a, true)} · loppu siirtyi taaksepäin`, { label: 'Kumoa', fn: undo });
}
function cropSel() {
  const sec = cur(), { a, b } = S.sel, D = secDur(sec);
  edit(() => { cutRange(sec, b, D); cutRange(sec, 0, a); });
  S.sel = null; S.pos = secOffset(sec.id); fitView(); renderAll();
  toast(`Osioon jäi ${fmt(b - a, true)}`, { label: 'Kumoa', fn: undo });
}
function extractSel() {
  const sec = cur(), { a, b } = S.sel, D = secDur(sec);
  let mid;
  edit(() => {
    mid = newSection(); mid.clips = clone(sec.clips); cutRange(mid, b, D); cutRange(mid, 0, a);
    const add = [mid];
    if (b < D - 0.05) { const right = { id: uid(), name: sec.name + ' (jatkoa)', hue: sec.hue, clips: clone(sec.clips) }; cutRange(right, 0, b); add.push(right); }
    cutRange(sec, a, D); insertAfter(sec, ...add);
    if (a <= 0.05) S.entry.sections.splice(S.entry.sections.indexOf(sec), 1);
    S.secId = mid.id;
  });
  S.sel = null; S.pos = secOffset(mid.id); fitView(); renderAll();
  toast('Valinnasta tehtiin oma osio', { label: 'Kumoa', fn: undo });
}
function moveSection(s, d) {
  const L = S.entry.sections, i = L.indexOf(s), j = i + d; if (j < 0 || j >= L.length) return;
  edit(() => { L.splice(i, 1); L.splice(j, 0, s); });
}
async function deleteSection(s) {
  const D = secDur(s);
  if (D > 1) {
    const ok = await dialog({ title: `Poistetaanko ”${s.name}”?`, body: `Osiossa on ${fmt(D)} ääntä. Myöhemmät osiot siirtyvät taaksepäin. Poiston voi perua kumoa-nuolella.`, actions: [{ label: 'Peru', v: false }, { label: 'Poista osio', kind: 'danger', v: true }] });
    if (!ok) return;
  }
  edit(() => {
    const L = S.entry.sections, i = L.indexOf(s); L.splice(i, 1);
    if (!L.length) L.push({ id: uid(), name: 'Osio 1', hue: 0, clips: [] });
    if (S.secId === s.id) S.secId = (L[i] || L[i - 1]).id;
  });
  fitView(); renderAll();
}
function secMenu(anchor, s, i) {
  const L = S.entry.sections;
  menu(anchor, [
    { icon: 'pen', label: 'Nimeä uudelleen', fn: () => { selectSection(s.id, true); const n = $('#shName'); n.focus(); n.select(); } },
    { icon: 'up', label: 'Siirrä ylemmäs', disabled: i === 0, fn: () => moveSection(s, -1) },
    { icon: 'down', label: 'Siirrä alemmas', disabled: i === L.length - 1, fn: () => moveSection(s, 1) },
    { icon: 'import', label: 'Tuo äänite tämän perään', fn: () => { selectSection(s.id, true); $('#fVoice').click(); } },
    { icon: 'trash', label: 'Poista osio', danger: true, fn: () => deleteSection(s) },
  ]);
}
function openSilence() { if (secDur(cur()) <= 0) return; S.sel = null; S.nr = null; S.sil = S.sil || { scope: 'sec', min: 1, keep: 0.4, sens: 0 }; renderTools(); drawAll(); }
