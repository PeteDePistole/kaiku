// Kaiku – Äänitykset-näkymä (kirjasto) ja nauhoitusten hallinta
'use strict';

/* ---- päiväkirja ---- */
async function createEntry() {
  if (S.recording) return;
  Player.stop();
  const e = newEntry(); S.entries.unshift(e);
  try { await saveEntry(e); } catch (err) { }
  closeLibrary();
  await openEntry(e.id);
  toast('Uusi nauhoitus aloitettu · paina ● kun olet valmis');
}
function showLoading(msg) {
  let l = $('.loading');
  if (!msg) { if (l) l.remove(); return; }
  if (!l) { l = el('div', 'loading'); document.body.appendChild(l); }
  l.textContent = msg;
}
async function openEntry(id) {
  Player.stop(); S.sil = null;
  const e = S.entries.find(x => x.id === id); if (!e) return;
  S.entry = e; S.hist = { past: [], future: [] }; S.sel = null; S.pos = 0;
  const need = new Set(); e.sections.forEach(s => s.clips.forEach(c => need.add(c.src)));
  for (const k of [...SRC.keys()]) if (!need.has(k)) SRC.delete(k);
  const todo = [...need].filter(k => !SRC.has(k));
  if (todo.length || (e.music && !MUS.has(e.music.src))) showLoading('Avataan nauhoitusta…');
  for (const k of todo) { try { await loadSource(k); } catch (err) { console.warn(err); } }
  if (e.music) { try { await loadMusic(e.music.src); } catch (err) { console.warn(err); } }
  showLoading(false);
  let pruned = false;
  e.sections.forEach(s => { const n = s.clips.length; s.clips = s.clips.filter(c => SRC.has(c.src)); if (s.clips.length !== n) pruned = true; });
  S.secId = e.sections[0].id; S.ver++; fitView();
  if (pruned) scheduleSave(); else setSave(S.dbOk ? 'saved' : 'memory');
  renderAll();
}
async function deleteEntry(id) {
  const e = S.entries.find(x => x.id === id); if (!e) return;
  const name = e.title || cap(fiLong.format(new Date(e.created)));
  const ok = await dialog({ title: 'Poistetaanko nauhoitus?', body: `”${name}” ja sen äänitteet poistetaan tältä laitteelta pysyvästi. Tätä ei voi kumota.`, actions: [{ label: 'Peru', v: false }, { label: 'Poista', kind: 'danger', v: true }] });
  if (!ok) return;
  S.entries = S.entries.filter(x => x !== e);
  if (S.dbOk) { try { await DB.del('entries', id); } catch (err) { } }
  if (S.entry === e) {
    if (!S.entries.length) { const n = newEntry(); S.entries = [n]; try { await saveEntry(n); } catch (err) { } }
    await openEntry(S.entries[0].id);
  }
  if (S.dbOk) gc(S.entries);
  renderLibrary();
}
async function gc(entries) {
  try {
    const used = new Set();
    entries.forEach(e => { e.sections.forEach(s => s.clips.forEach(c => used.add(c.src))); if (e.music) used.add(e.music.src); });
    const metas = (await DB.all('sources')) || [];
    for (const m of metas) if (!used.has(m.id) && m.done !== false && !SRC.has(m.id) && !MUS.has(m.id)) { await DB.del('sources', m.id); await DB.delChunks(m.id); }
  } catch (e) { console.warn(e); }
}
async function recover(entries) {
  let n = 0;
  try {
    const metas = (await DB.all('sources')) || [];
    for (const m of metas) {
      if (m.kind !== 'pcm' || m.done !== false) continue;
      const parts = (await DB.chunks(m.id)) || []; let len = 0; const bps = m.fmt === 'f32' ? 4 : 2; parts.forEach(p => len += p.buf.byteLength / bps);
      m.done = true; m.length = len; await DB.put('sources', m);
      const e = entries.find(x => x.id === m.entryId);
      if (e && len > (m.sr || SR) * 0.3 && !e.sections.some(s => s.clips.some(c => c.src === m.id))) {
        const sec = e.sections.find(s => s.id === m.secId) || e.sections[e.sections.length - 1];
        sec.clips.push({ src: m.id, in: 0, out: len / (m.sr || SR) }); e.updated = Date.now();
        await saveEntry(e); n++;
      }
    }
  } catch (e) { console.warn(e); }
  return n;
}
let libEl = null;
function openLibrary() { if (S.recording) return; Player.stop(); renderTransport(); libEl = el('div', 'library'); libEl.setAttribute('role', 'dialog'); libEl.setAttribute('aria-label', 'Päiväkirja'); document.body.appendChild(libEl); renderLibrary(); }
function closeLibrary() { if (libEl) { libEl.remove(); libEl = null; } }
async function renderLibrary() {
  if (!libEl) return;
  const list = S.entries.slice().sort((a, b) => b.created - a.created);
  const today = list.some(e => new Date(e.created).toDateString() === new Date().toDateString());
  let usage = '';
  try { if (navigator.storage && navigator.storage.estimate) { const est = await navigator.storage.estimate(); if (est.usage) usage = ' · laitteella ' + fmtMB(est.usage); } } catch (e) { }
  if (!libEl) return;
  const total = list.reduce((a, e) => a + (e.dur || 0), 0);
  libEl.innerHTML = `<div class="lib-head"><h1>Äänitykset</h1><p>${plural(list.length, 'nauhoitus', 'nauhoitusta')} · ${fmt(total)} ääntä${usage}</p><span class="spacer"></span><button class="btn" id="libClose">${icon('x', 18)}<span>Sulje</span></button></div><div class="grid" id="libGrid"></div>`;
  const g = $('#libGrid', libEl);
  const nw = el('button', 'card new');
  nw.innerHTML = `<span class="plus">${icon('plus', 22, 2.2)}</span><b>Uusi äänitys</b><span>${cap(fiLong.format(new Date()))}</span>`;
  nw.onclick = createEntry; g.appendChild(nw);
  list.forEach((e, i) => {
    const c = el('div', 'card' + (e === S.entry ? ' on' : '')); c.style.animationDelay = Math.min(i * 30, 300) + 'ms';
    const d = new Date(e.created), dur = e.dur != null ? e.dur : e.sections.reduce((a, s) => a + secDur(s), 0);
    const bars = (e.bars || e.sections.map(s => ({ h: s.hue, d: secDur(s) }))).filter(b => b.d > 0);
    c.innerHTML = `<button class="open"><span class="wd">${esc(dayWord(e.created))} · klo ${fiTime.format(d)}</span><span class="day">${esc(fiDay.format(d))}</span><span class="ti${e.title ? '' : ' dim'}"></span><span class="mt">${plural(e.sections.length, 'osio', 'osiota')} · ${fmt(dur)}${e.music ? ' · ♪' : ''}</span></button><div class="bar">${bars.map(b => `<i style="--hue:${HUES[b.h]};flex:${Math.max(b.d, 0.001)}"></i>`).join('')}</div><button class="icon-btn del" aria-label="Poista nauhoitus">${icon('trash', 18)}</button>`;
    c.querySelector('.ti').textContent = e.title || 'Nimetön';
    c.querySelector('.open').onclick = async () => { closeLibrary(); if (e !== S.entry) await openEntry(e.id); };
    c.querySelector('.del').onclick = () => deleteEntry(e.id);
    g.appendChild(c);
  });
  $('#libClose', libEl).onclick = closeLibrary;
}
