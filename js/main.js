// Kaiku – Piirtosilmukka ja käynnistys
'use strict';

/* =========================================================
   Silmukka
   ========================================================= */
let rafOn = false, frameN = 0;
function loop() { if (rafOn) return; rafOn = true; requestAnimationFrame(frame); }
function frame() {
  let keep = false; frameN++;
  if (Player.playing) { keep = true; const p = Player.pos(); if (p != null) S.pos = p / SR; follow(); }
  if (S.recording) {
    keep = true; const sec = S.entry.sections.find(s => s.id === REC.secId);
    S.pos = secOffset(REC.secId) + secDur(sec); recView();
    if (frameN % 30 === 0) { renderRail(); renderSecHead(); }
  }
  drawWave();
  if (!S.recording || frameN % 6 === 0) drawOverview();
  renderClock();
  if (keep) requestAnimationFrame(frame); else { rafOn = false; renderTransport(); renderTools(); }
}

/* =========================================================
   Käynnistys
   ========================================================= */
function bindStatic() {
  $('#bNew').innerHTML = icon('plus', 20, 2);
  $('#bRail').innerHTML = icon('menu', 22);
  $('#bAddSec').innerHTML = icon('plus', 18) + '<span>Uusi osio</span>';
  $('#bImpSec').innerHTML = icon('import', 18) + '<span>Tuo äänite</span>'; $('#bImpSec').onclick = () => { closeRailNarrow(); $('#fVoice').click(); };
  $('#bUndo').innerHTML = icon('undo', 20); $('#bRedo').innerHTML = icon('redo', 20);
  $('#bExport').innerHTML = icon('share', 19);
  $('#bLib').onclick = openLibrary; $('#bNew').onclick = createEntry; $('#bAddSec').onclick = addSection;
  $('#bRail').onclick = () => $('#app').classList.toggle('rail-open');
  $('#bUndo').onclick = undo; $('#bRedo').onclick = redo; $('#bExport').onclick = openExport;
  $('#bPlay').onclick = togglePlay;
  $('#bMic').innerHTML = icon('mic', 21); $('#bMic').onclick = e => micMenu(e.currentTarget);
  // Äänitysnappi reagoi heti kosketukseen (pointerdown). Click jää vain näppäimistölle, koska
  // iOS voi hylätä clickin, jos sormi liikahtaa tai napin sisältö muuttuu kesken painalluksen.
  let recTap = 0;
  const recPress = () => {
    const now = Date.now(); if (now - recTap < 300) return; recTap = now;
    if (S.recording) stopRec();
    else if (S.starting) S.stopPending = !S.stopPending;
    else startRec();
  };
  $('#bRecSec').innerHTML = icon('plus', 18) + '<span>Uusi osio</span>'; $('#bRecSec').onclick = recSplit;
  const bRec = $('#bRec');
  // Kosketuksessa vain pointerup antaa sivulle käyttäjän luvan (mikrofoni, äänikonteksti). Pointer capture
  // varmistaa, että vapautus rekisteröidään, vaikka sormi liukuisi napin reunan yli.
  let recPtr = null;
  bRec.addEventListener('pointerdown', e => { if (e.button !== 0) return; recPtr = e.pointerId; try { bRec.setPointerCapture(e.pointerId); } catch (er) { } });
  bRec.addEventListener('pointerup', e => { if (recPtr !== e.pointerId) return; recPtr = null; e.preventDefault(); recPress(); });
  bRec.addEventListener('pointercancel', () => { recPtr = null; });
  bRec.addEventListener('click', e => { e.preventDefault(); if (e.detail === 0) recPress(); });
  $('#fVoice').onchange = e => { const f = e.target.files[0]; e.target.value = ''; importVoice(f); };
  $('#fMusic').onchange = e => { const f = e.target.files[0]; e.target.value = ''; importMusic(f); };
  const ti = $('#eTitle');
  ti.oninput = () => { if (/\n/.test(ti.value)) ti.value = ti.value.replace(/\s*\n\s*/g, ' '); S.entry.title = ti.value; fitTitle(); scheduleSave(); };
  ti.onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); ti.blur(); } };
  const sn = $('#shName');
  sn.oninput = () => { sn.style.width = (Math.max(3, sn.value.length) + 1.5) + 'ch'; };
  sn.onchange = () => { const v = sn.value.trim(), s = cur(); if (v && v !== s.name) edit(() => { s.name = v; }); else sn.value = s.name; };
  sn.onkeydown = e => { if (e.key === 'Enter') sn.blur(); if (e.key === 'Escape') { sn.value = cur().name; sn.blur(); } };
  document.addEventListener('keydown', e => {
    if (e.target.closest && e.target.closest('input,textarea,select,[contenteditable="true"]')) return;
    if ($('.scrim') || libEl) { if (e.key === 'Escape') { const s = $('.scrim'); if (s) s.click(); else closeLibrary(); } return; }
    const mod = e.metaKey || e.ctrlKey;
    if (mod && e.key.toLowerCase() === 'z') { e.preventDefault(); e.shiftKey ? redo() : undo(); }
    else if (e.key === ' ') { e.preventDefault(); togglePlay(); }
    else if (e.key.toLowerCase() === 'r' && !mod) { e.preventDefault(); S.recording ? stopRec() : startRec(); }
    else if ((e.key === 'Backspace' || e.key === 'Delete') && S.sel) { e.preventDefault(); deleteSel(); }
    else if (e.key === 'Escape') { if (S.sil) closeSilence(); else if (S.sel) { S.sel = null; renderTools(); drawWave(); } }
    else if (e.key === 'ArrowLeft') skip(-5); else if (e.key === 'ArrowRight') skip(5);
  });
  const ro = new ResizeObserver(() => { DPR = Math.min(window.devicePixelRatio || 1, 3); hatch = null; const a = sizeCanvas($('#wC')), b = sizeCanvas($('#ovC')); WC.key = ''; if (a || b) drawAll(); });
  ro.observe($('#wave')); ro.observe($('#ov'));
  window.addEventListener('pagehide', () => { if (S.recording) flushChunk(); });
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && AC && AC.state === 'interrupted') AC.resume().catch(() => { }); });
  // Koko sovellusta ei voi zoomata (nipistys, kaksoisnapautus, Ctrl/⌘ + rulla tai +/−).
  // Ainoastaan aaltomuodon oma zoomaus toimii: sen omat käsittelijät ajetaan ennen näitä.
  ['gesturestart', 'gesturechange', 'gestureend'].forEach(t => document.addEventListener(t, e => e.preventDefault(), { passive: false }));
  document.addEventListener('touchmove', e => { if (e.touches && e.touches.length > 1) e.preventDefault(); }, { passive: false });
  document.addEventListener('wheel', e => { if (e.ctrlKey || e.metaKey) e.preventDefault(); }, { passive: false });
  document.addEventListener('keydown', e => { if ((e.ctrlKey || e.metaKey) && ['+', '-', '=', '0', '_'].includes(e.key)) e.preventDefault(); }, true);
  setupGestures();
  bindMonitor();
}
async function boot() {
  bindStatic(); ac();
  S.dbOk = await DB.open();
  let entries = [];
  if (S.dbOk) { try { entries = (await DB.all('entries')) || []; } catch (e) { S.dbOk = false; } }
  let recovered = 0;
  if (S.dbOk && entries.length) recovered = await recover(entries);
  if (!entries.length) {
    showLoading('Valmistellaan…'); await sleep(20);
    const demo = await makeDemo(); entries = [demo];
    try { await saveEntry(demo); } catch (e) { }
  } else if (S.dbOk) gc(entries);
  entries.sort((a, b) => b.updated - a.updated);
  S.entries = entries;
  await openEntry(entries[0].id);
  if (recovered) toast('Keskeytynyt äänitys palautettiin (' + plural(recovered, 'kpl', 'kpl') + ')');
}
boot().catch(e => { console.error(e); showLoading(false); dialog({ title: 'Käynnistys ei onnistunut', body: String(e && e.message || e) }); });
