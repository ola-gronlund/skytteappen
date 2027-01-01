// Skytteappen, testversion med OG-komponenter. Bildanalysen ligger oförändrad i scorer.js.
(function(){
  const $ = id => document.getElementById(id);
  const S = window.TargetScorer;
  const TYPES = {
    p5:  { label: 'Precision', long: 'Precision, 5 skott', shots: 5, c30: false },
    c30: { label: 'Snabbserie C30', long: 'Snabbserie C30, 6 skott', shots: 6, c30: true },
    p15: { label: '15-skottsserie', long: '15-skottsserie, 3 × 5 skott', shots: 5, c30: false }
  };
  const CAL_NAMES = { '5.6': '.22', '7.8': '.32', '9': '9 mm', '9.1': '.38 / .357', '10.9': '.44', '11.5': '.45' };
  const calName = v => v ? (CAL_NAMES[String(parseFloat(v))] || (v + ' mm')) : '–';
  const calShort = v => calName(v).replace(' / .357', '');
  // Guldserie: .22 minst 46 poäng, grovkaliber minst 43, C30 6 av 6
  const goldLimit = c => parseFloat(c) < 6 ? 46 : 43;

  // ---------- Lagring: passet i localStorage, bilderna i IndexedDB ----------
  // Egna nycklar, så att den vanliga appens resultat aldrig rörs
  const PKEY = 'skytte-test-pass-v2', AKEY = 'skytte-test-arkiv', DEMO = new URLSearchParams(location.search).has('exempel');
  function loadPass(){ try { return JSON.parse(localStorage.getItem(PKEY)); } catch(e){ return null; } }
  function savePass(){ if (DEMO) return; try { localStorage.setItem(PKEY, JSON.stringify(pass)); } catch(e){} }
  function newPass(){ return { start: Date.now(), names: { 1: {}, 2: {} }, lag: { 1: [], 2: [] } }; }
  let pass = loadPass() || newPass();
  let dbp = null;
  function db(){
    if (dbp) return dbp;
    dbp = new Promise((res, rej) => { try { const r = indexedDB.open('skytte-test-bilder', 1); r.onupgradeneeded = () => r.result.createObjectStore('img'); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); } catch(e){ rej(e); } });
    return dbp;
  }
  async function imgPut(k, v){ try { const d = await db(); await new Promise((res, rej) => { const t = d.transaction('img', 'readwrite'); t.objectStore('img').put(v, k); t.oncomplete = res; t.onerror = () => rej(t.error); }); return true; } catch(e){ return false; } }
  async function imgGet(k){ try { const d = await db(); return await new Promise((res, rej) => { const q = d.transaction('img').objectStore('img').get(k); q.onsuccess = () => res(q.result); q.onerror = () => rej(q.error); }); } catch(e){ return null; } }

  // ---------- Tillstånd ----------
  let lag = 1, del = 0, editing = null;
  let addMode = false, undoStack = [], cover = null;
  // Hur långt ut från mitten bilden räcker åt alla håll, i mm, och vilken ring det motsvarar
  function coverage(d, w, h){
    const px = d.r / 100, mm = Math.min(d.cx, d.cy, w - d.cx, h - d.cy) / px;
    const ring = Math.max(1, Math.min(10, Math.ceil(11 - mm / 25)));
    return { mm, ring };
  }
  let img = null, disc = null, hits = [], prev = [], sel = -1, showRings = true, view = null, drag = null;
  // Inzoomning i bilden (nyp med två fingrar eller dubbeltryck) och att tillfälligt dölja markeringarna
  let zoom = { z: 1, cx: 0, cy: 0 }, peeking = false, pan = null, tapAt = null;
  const pointers = new Map();
  function resetZoom(){ zoom = { z: 1, cx: 0, cy: 0 }; pinch = null; pan = null; }
  let pinch = null;
  let detCal = null, recCal = null;
  const series = () => pass.lag[lag];
  const selNr = { 1: null, 2: null };
  const latest = () => series()[series().length - 1] || null;
  const cur = () => (selNr[lag] && series().find(s => s.nr === selNr[lag])) || latest();
  const isOld = () => cur() && cur() !== latest();
  const curTyp = () => (editing ? editing.typ : (cur() ? cur().typ : 'p5'));
  const isC30 = () => TYPES[curTyp()].c30;
  const autoCal = () => $('kaliber').value === 'auto';
  const cal = () => autoCal() ? (recCal || detCal || 5.6) : parseFloat($('kaliber').value);
  const guessCal = d => d > 0 ? (d < 5.0 ? 5.6 : 9.0) : null;
  const expected = () => TYPES[curTyp()].shots;
  const nameOf = (l, b) => (pass.names[l] || {})[b] || '';

  for (let i = 1; i <= 8; i++) { const o = document.createElement('option'); o.value = i; o.textContent = 'Bana ' + i; $('bana').appendChild(o); }
  const lower = s => s[0].toLowerCase() + s.slice(1);

  function fmtDate(t){ return new Date(t).toLocaleDateString('sv-SE', { weekday: 'short', day: 'numeric', month: 'short' }) + ', startat ' + new Date(t).toLocaleTimeString('sv-SE', { hour: '2-digit', minute: '2-digit' }); }

  // ---------- Serie och skjutlag ----------
  function laneDone(s, b){ const r = s.lanes[b]; if (!r) return false; return s.typ === 'p15' ? !!(r.series && r.series[2]) : true; }
  function partDone(s, b, d){ const r = s.lanes[b]; return s.typ === 'p15' ? !!(r && r.series && r.series[d]) : !!r; }
  function nextLane(s){ for (let b = 1; b <= 8; b++) if (!partDone(s, b, del)) return b; return null; }

  // ---------- Vyer och dialoger ----------
  const el = (tag, text, cls) => { const e = document.createElement(tag); if (text != null) e.textContent = text; if (cls) e.className = cls; return e; };
  const smooth = () => matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth';
  // Resultatet visas i kortet under serien, som i den vanliga appen
  function showResult(){
    $('result').classList.remove('hidden'); $('vidBtn').removeAttribute('rank');
    $('result').scrollIntoView({ behavior: smooth(), block: 'start' }); $('where').focus({ preventScroll: true });
  }
  function toTop(){ window.scrollTo({ top: 0, behavior: smooth() }); ($('vidRow').classList.contains('hidden') ? $('serieTitle') : $('vidBtn')).focus({ preventScroll: true }); }
  function note(type, heading, text){ const m = el('og-message', text || ''); m.setAttribute('type', type); if (heading) m.setAttribute('heading', heading); return m; }
  let flash = null;
  // Fråga i en dialog i stället för "tryck igen inom tre sekunder"
  function ask(title, text, ok){
    return new Promise(res => {
      const d = $('askDlg'); $('askT').textContent = title; $('askB').textContent = text; $('askOk').textContent = ok;
      let yes = false; $('askOk').onclick = () => { yes = true; d.close(); }; $('askNo').onclick = () => d.close();
      d.onclose = () => res(yes); d.showModal(); $('askNo').focus();
    });
  }

  function renderSerie(){
    $('passLine').textContent = 'Träningspass, ' + fmtDate(pass.start);
    [1, 2].forEach(l => { const ss = pass.lag[l]; $('lag' + l + 's').textContent = ss.length ? 'serie ' + ss.length : 'ingen serie'; $('lag' + l).setAttribute('aria-pressed', l === lag); });
    const s = cur(), ss = series(), old = isOld();
    ['scanFields', 'scanBtns', 'vidRow', 'oldBtns'].forEach(i => $(i).classList.toggle('hidden', !s));
    $('delserie').classList.toggle('hidden', !s || s.typ !== 'p15');
    $('prog').innerHTML = ''; $('laneCells').innerHTML = '';
    if (!s) { $('serieTitle').textContent = 'Ingen serie startad'; $('progText').textContent = 'Starta skjutlagets första serie med knappen nedan.'; }
    else {
      $('serieTitle').textContent = 'Serie ' + s.nr + ', ' + lower(TYPES[s.typ].label);
      let n = 0;
      for (let b = 1; b <= 8; b++) { const ok = s.typ === 'p15' ? partDone(s, b, del) : laneDone(s, b); if (ok) n++; $('prog').appendChild(el('span', null, ok ? 'on' : '')); }
      const nb = nextLane(s);
      $('progText').textContent = (s.typ === 'p15' ? 'Del ' + (del + 1) + ': ' : '') + n + ' av 8 banor skannade, ' + (nb ? 'nästa är bana ' + nb : 'klar');
      document.querySelectorAll('#delserie og-button').forEach(b => b.setAttribute('aria-pressed', +b.dataset.s === del));
      // Banornas resultat i vald serie
      for (let b = 1; b <= 8; b++) {
        const sm = laneSummary(s, b), o = ringOf(s, sm), c = el('button', null, 'lc'); c.type = 'button';
        const r = el('og-series-ring'); r.setAttribute('type', o.type); r.setAttribute('result', o.result); r.setAttribute('value', o.value);
        const num = el('span', 'B' + b); num.setAttribute('aria-hidden', 'true');
        c.append(el('span', 'Bana ' + b + ':', 'og-visually-hidden'), r, num);
        c.onclick = () => { if (sm) { back0 = c; lastLane = b; showSerie(b, s); } else { $('bana').value = b; $('bana').focus(); } };
        $('laneCells').appendChild(c);
      }
    }
    $('nyField').setAttribute('label', 'Serietyp för serie ' + (ss.length + 1));
    if (latest()) $('typ').value = latest().typ;
    // Serieväljare
    $('tabsWrap').classList.toggle('hidden', ss.length < 2); $('tabs').innerHTML = '';
    ss.forEach(x => {
      const b = el('og-option', x.nr); b.setAttribute('size', 'md');
      b.setAttribute('aria-pressed', x === s); b.setAttribute('aria-label', 'Serie ' + x.nr + ', ' + lower(TYPES[x.typ].label) + (x === latest() ? ', pågående' : ''));
      b.onclick = () => { selNr[lag] = x === latest() ? null : x.nr; del = 0; closeResult(); gotoNext(); hidePanels(); renderSerie(); $('tabs').children[x.nr - 1].focus(); };
      $('tabs').appendChild(b);
    });
    $('eyebrow').textContent = old ? 'Tidigare serie' : 'Pågående serie';
    $('oldWarn').classList.toggle('hidden', !old); $('oldWarn').innerHTML = '';
    if (old) $('oldWarn').appendChild(note('warning', `Du är i serie ${s.nr}, inte den pågående serien ${latest().nr}`, 'En ny skanning här ersätter den sparade tavlan för banan.'));
    $('serieBtns').classList.toggle('hidden', old || !$('nySerie').classList.contains('hidden'));
    $('nySerieBtn').textContent = ss.length ? 'Ny serie' : 'Starta serie 1';
    $('nySerieBtn').toggleAttribute('rank', false); if (!ss.length) $('nySerieBtn').setAttribute('rank', 'primary');
    $('backBtnRow').classList.toggle('hidden', !old);
    if (old) $('tillbaka').textContent = 'Tillbaka till pågående serie ' + latest().nr;
    $('notes').innerHTML = ''; if (flash) { $('notes').appendChild(note(...flash)); flash = null; }
  }
  function gotoNext(){ const s = cur(); if (!s) return; const nb = nextLane(s); if (nb) $('bana').value = nb; }

  function setLag(n){ lag = n; del = 0; closeResult(); hidePanels(); const s = cur(); if (s && s.typ === 'p15') { while (del < 2 && !nextLane(s)) del++; } gotoNext(); renderSerie(); renderList(); }
  $('lag1').onclick = () => setLag(1); $('lag2').onclick = () => setLag(2);
  document.querySelectorAll('#delserie og-button').forEach(b => b.onclick = () => { del = +b.dataset.s; closeResult(); gotoNext(); renderSerie(); });
  function hidePanels(){ $('nySerie').classList.add('hidden'); $('bytPanel').classList.add('hidden'); $('serieBtns').classList.toggle('hidden', !!isOld()); }
  $('nySerieBtn').onclick = () => { $('bytPanel').classList.add('hidden'); $('nySerie').classList.remove('hidden'); $('serieBtns').classList.add('hidden'); $('typ').focus(); };
  $('nyAvbryt').onclick = () => { hidePanels(); $('nySerieBtn').focus(); };
  $('nyStart').onclick = () => {
    series().push({ nr: series().length + 1, typ: $('typ').value, start: Date.now(), lanes: {} });
    selNr[lag] = null; savePass(); del = 0; closeResult(); hidePanels(); $('bana').value = 1; renderSerie(); renderList(); toTop();
  };
  $('tillbaka').onclick = () => { selNr[lag] = null; del = 0; closeResult(); gotoNext(); hidePanels(); renderSerie(); toTop(); };
  $('bytTyp').onclick = () => { const s = cur(); if (!s) return; hidePanels(); $('bytSel').value = s.typ; $('bytPanel').classList.remove('hidden'); bytCheck(); $('bytSel').focus(); };
  function bytCheck(){
    const s = cur(), to = $('bytSel').value, has = Object.keys(s.lanes).length > 0;
    const ok = !has || (s.typ !== 'p15' && to !== 'p15') || to === s.typ;
    $('bytOk').disabled = !ok || to === s.typ;
    $('bytNote').textContent = !ok ? 'En 15-skottsserie sparas på ett annat sätt. Ta bort serien och starta en ny i stället.' : to === s.typ ? 'Välj en annan typ än den serien har nu.' : has ? 'Sparade tavlor räknas om enligt den nya typen.' : '';
  }
  $('bytSel').onchange = bytCheck;
  $('bytAvbryt').onclick = () => { hidePanels(); $('bytTyp').focus(); };
  $('bytOk').onclick = () => {
    const s = cur(), to = $('bytSel').value;
    s.typ = to;
    Object.values(s.lanes).forEach(r => { if (r && r.hits) { const sc = recScores(r, to); r.expected = TYPES[to].shots; r.inside = sc.filter(x => x.hit).length; r.total = sc.reduce((a, x) => a + (x.score || 0), 0); } });
    savePass(); hidePanels(); renderSerie(); renderList(); $('bytTyp').focus();
  };
  $('taBort').onclick = async () => {
    const s = cur(); if (!s) return;
    const n = Object.keys(s.lanes).length;
    if (!await ask('Ta bort serie ' + s.nr + '?', (n === 1 ? 'Resultatet för 1 bana försvinner.' : n ? 'Resultaten för ' + n + ' banor försvinner.' : 'Inga banor är skannade.') + ' Det går inte att ångra.', 'Ta bort')) return;
    const ss = series(), i = ss.indexOf(s);
    if (i >= 0) ss.splice(i, 1);
    ss.forEach((x, k) => x.nr = k + 1);
    selNr[lag] = null; del = 0; savePass(); closeResult(); hidePanels(); gotoNext(); renderSerie(); renderList(); toTop();
  };
  $('nyttPass').onclick = async () => {
    if (!await ask('Avsluta passet?', 'Båda skjutlagens resultat flyttas till arkivet och ett nytt, tomt pass börjar.', 'Avsluta')) return;
    if (!DEMO) try { const old = JSON.parse(localStorage.getItem(AKEY) || '[]'); old.push(pass); localStorage.setItem(AKEY, JSON.stringify(old)); } catch(e){}
    pass = newPass(); savePass(); setLag(1); toTop();
  };
  $('kaliber').onchange = () => { renderScore(); draw(); };

  function closeResult(){ resetZoom(); undoStack = []; $('undo').disabled = true; setAdd(false); recCal = null; img = null; disc = null; hits = []; prev = []; sel = -1; editing = null; msgKey = ''; $('result').classList.add('hidden'); $('vidBtn').setAttribute('rank', 'primary'); }
  $('cancel').onclick = () => { fromVideo = false; closeResult(); renderSerie(); toTop(); };

  // Tidigare delseriers hål i en 15-skottsserie (lagas inte mellan delarna), i mm från mitten
  function prevMm(s, b, upto){
    const r = s && s.lanes[b]; if (!r || !r.series) return [];
    const out = [];
    for (let i = 0; i < upto; i++) { const d = r.series[i]; if (!d) continue; const px = d.disc.r / 100; d.hits.forEach(h => out.push({ mx: (h.x - d.disc.cx) / px, my: (h.y - d.disc.cy) / px, s: i })); }
    return out;
  }
  function loadPrev(){
    const s = editing ? editing.serie : cur(), d = editing ? editing.del : del, b = editing ? editing.bana : $('bana').value;
    prev = s && s.typ === 'p15' ? prevMm(s, b, d) : [];
  }

  // ---------- Bild och analys ----------
  async function loadBlob(blob){
    if (!cur()) return;
    let bmp;
    try { bmp = await createImageBitmap(blob, { imageOrientation: 'from-image' }); } catch(e){ bmp = await createImageBitmap(blob); }
    const s = Math.min(1, 4000 / Math.max(bmp.width, bmp.height));
    const c = document.createElement('canvas'); c.width = Math.round(bmp.width * s); c.height = Math.round(bmp.height * s);
    c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
    img = c; editing = null; showResult();
    analyze();
  }
  function analyze(){
    resetZoom();
    $('spin').style.display = 'flex'; $('spin').textContent = 'Analyserar bilden';
    setTimeout(() => {
      const data = img.getContext('2d').getImageData(0, 0, img.width, img.height);
      recCal = null; undoStack = []; $('undo').disabled = true; setAdd(false);
      const r = S.analyze(data, { caliber: autoCal() ? 9.0 : cal(), targetPxPerMm: 5.5, maxRadiusMm: 262 });
      if (r.ok && autoCal()) detCal = guessCal(r.nRound >= 2 ? r.holeDiamMm : 0) || detCal || 5.6;
      $('spin').style.display = 'none'; $('spin').textContent = '';
      loadPrev();
      if (!r.ok) {
        disc = { cx: img.width / 2, cy: img.height / 2, r: Math.min(img.width, img.height) * 0.4 }; hits = [];
      } else {
        disc = r.disc;
        const px = disc.r / 100, tol = Math.max(3, cal() * 0.6), used = new Set();
        hits = [];
        r.hits.forEach(h => {
          const mx = (h.x - disc.cx) / px, my = (h.y - disc.cy) / px;
          let best = -1, bd = Infinity;
          prev.forEach((p, i) => { if (used.has(i)) return; const d = Math.hypot(p.mx - mx, p.my - my); if (d < tol && d < bd) { bd = d; best = i; } });
          if (best >= 0) used.add(best); else hits.push({ x: h.x, y: h.y, merged: h.merged, adj: h.adj || 0 });
        });
      }
      cover = r.ok ? coverage(disc, img.width, img.height) : null;
      sel = -1; draw(); renderScore(r.ok ? null : 'Ta en ny bild rakt framifrån där hela den svarta ytan syns, eller justera ringarna för hand.');
    }, 30);
  }
  $('camPick').onclick = () => $('cam').click(); $('filePick').onclick = () => $('pick').click();
  $('cam').onchange = e => { fromVideo = false; if (e.target.files[0]) loadBlob(e.target.files[0]); e.target.value = ''; };
  $('pick').onchange = e => { fromVideo = false; if (e.target.files[0]) loadBlob(e.target.files[0]); e.target.value = ''; };

  // ---------- Rita ----------
  function draw(){
    if (!img || !disc) return;
    const cv = $('cv'), dpr = window.devicePixelRatio || 1, W = $('stage').clientWidth;
    let half = disc.r * (isC30() ? 1.62 : 1.12);
    hits.forEach(h => { half = Math.max(half, Math.hypot(h.x - disc.cx, h.y - disc.cy) + disc.r * 0.15); });
    half = Math.min(half, disc.r * 2.7);
    const base = { x0: disc.cx - half, y0: disc.cy - half, size: half * 2 };
    if (zoom.z > 1) {
      const size = base.size / zoom.z;
      const x0 = Math.min(base.x0 + base.size - size, Math.max(base.x0, zoom.cx - size / 2));
      const y0 = Math.min(base.y0 + base.size - size, Math.max(base.y0, zoom.cy - size / 2));
      view = { x0, y0, size, base };
      zoom.cx = x0 + size / 2; zoom.cy = y0 + size / 2;
    } else view = { x0: base.x0, y0: base.y0, size: base.size, base };
    $('zoomBtn').textContent = zoom.z > 1 ? 'Visa hela bilden' : 'Förstora bilden';
    cv.width = Math.round(W * dpr); cv.height = Math.round(W * dpr);
    const k = cv.width / view.size, ctx = cv.getContext('2d');
    ctx.fillStyle = '#E4E1D6'; ctx.fillRect(0, 0, cv.width, cv.height);
    ctx.drawImage(img, view.x0, view.y0, view.size, view.size, 0, 0, cv.width, cv.height);
    const px = disc.r / 100, cx = (disc.cx - view.x0) * k, cy = (disc.cy - view.y0) * k;
    if (peeking) return; // bara bilden, utan några markeringar
    if (showRings) {
      ctx.lineWidth = 1.5 * dpr; ctx.strokeStyle = 'rgba(80,220,120,.9)';
      for (const mm of [12.5, 25, 50, 75, 100, 125, 150, 175, 200, 225, 250]) { ctx.beginPath(); ctx.arc(cx, cy, mm * px * k, 0, Math.PI * 2); ctx.stroke(); }
    }
    if (isC30()) {
      const R = S.C30_R * px * k, a = Math.asin(S.C30_FLAT / S.C30_R);
      ctx.beginPath(); ctx.arc(cx, cy, R, Math.PI - a, 2 * Math.PI + a); ctx.closePath();
      ctx.lineWidth = 3 * dpr; ctx.setLineDash([10 * dpr, 6 * dpr]); ctx.strokeStyle = '#3B82F6'; ctx.stroke(); ctx.setLineDash([]);
    }
    prev.forEach(p => {
      const hx = cx + p.mx * px * k, hy = cy + p.my * px * k, hr = Math.max(cal() / 2 * px * k, 6 * dpr);
      ctx.beginPath(); ctx.arc(hx, hy, hr, 0, Math.PI * 2); ctx.lineWidth = 2 * dpr; ctx.strokeStyle = 'rgba(200,200,200,.9)'; ctx.stroke();
      ctx.font = `700 ${14 * dpr}px 'Familjen Grotesk', sans-serif`; ctx.fillStyle = 'rgba(230,230,230,.95)'; ctx.fillText('D' + (p.s + 1), hx + hr + 2 * dpr, hy + 4 * dpr);
    });
    // Träffbild: linje mellan de två skott som ligger längst ifrån varandra
    const g = groupPair(hits);
    if (g) { ctx.beginPath(); ctx.moveTo((hits[g.i].x - view.x0) * k, (hits[g.i].y - view.y0) * k); ctx.lineTo((hits[g.j].x - view.x0) * k, (hits[g.j].y - view.y0) * k); ctx.lineWidth = 2 * dpr; ctx.setLineDash([6 * dpr, 4 * dpr]); ctx.strokeStyle = 'rgba(242,163,58,.95)'; ctx.stroke(); ctx.setLineDash([]); }
    hits.forEach((h, i) => {
      const s = evalHit(h);
      // Konturen är lika stor som kulan (en mätmall): nuddar den ringlinjen räknas den högre ringen
      const hx = (h.x - view.x0) * k, hy = (h.y - view.y0) * k, hr = Math.max(cal() / 2 * px * k, 5 * dpr);
      const col = isC30() ? (s.hit ? '#34C759' : '#FF453A') : '#FF8A00';
      ctx.beginPath(); ctx.arc(hx, hy, hr, 0, Math.PI * 2);
      ctx.lineWidth = (i === sel ? 3.5 : 1.5) * dpr; ctx.strokeStyle = col; ctx.stroke();
      if (i === sel) { ctx.beginPath(); ctx.arc(hx, hy, hr + 3 * dpr, 0, Math.PI * 2); ctx.lineWidth = 1.5 * dpr; ctx.strokeStyle = '#FFFFFF'; ctx.stroke(); }
      if (s.unsure && i !== sel) { ctx.setLineDash([4 * dpr, 3 * dpr]); ctx.beginPath(); ctx.arc(hx, hy, hr + 5 * dpr, 0, Math.PI * 2); ctx.stroke(); ctx.setLineDash([]); }
      const label = shotLabelC(s, isC30());
      if (isC30() && s.hit) return;
      ctx.font = `700 ${16 * dpr}px 'Familjen Grotesk', sans-serif`;
      const tw = ctx.measureText(label).width + 8 * dpr, tx = hx + hr + 6 * dpr, ty = hy - hr - 22 * dpr;
      ctx.fillStyle = 'rgba(20,22,28,.85)'; ctx.fillRect(tx, ty, tw, 21 * dpr);
      ctx.fillStyle = '#FFFFFF'; ctx.fillText(label, tx + 4 * dpr, ty + 16 * dpr);
    });
  }
  window.addEventListener('resize', draw);

  // ---------- Poäng, träffbild, guld ----------
  function groupPair(pts){ let best = null; for (let i = 0; i < pts.length; i++) for (let j = i + 1; j < pts.length; j++) { const d = Math.hypot(pts[i].x - pts[j].x, pts[i].y - pts[j].y); if (!best || d > best.d) best = { i, j, d }; } return best; }
  // Träffbild i mm, centrum till centrum (= ytterkant till ytterkant minus kalibern)
  function groupMm(mmPts){ const g = groupPair(mmPts); return g ? g.d : null; }
  function recMm(rec){ const px = rec.disc.r / 100; return rec.hits.map(h => ({ x: (h.x - rec.disc.cx) / px, y: (h.y - rec.disc.cy) / px })); }
  function evalHit(h){ return isC30() ? S.c30Hit(h, disc, cal()) : S.scoreHit(h, disc, cal()); }
  function shotLabelC(s, c30){ return c30 ? (s.hit ? 'Träff' : 'Miss') : s.isX ? '10x' : s.score === 0 ? 'Miss' : String(s.score); }
  function current(){
    const sc = hits.map(evalHit);
    return { sc, inside: sc.filter(s => s.hit).length, total: sc.reduce((a, s) => a + (s.score || 0), 0), unsure: sc.filter(s => s.unsure).length };
  }
  function recScores(rec, typ){ const c = parseFloat(rec.cal) || 5.6; return rec.hits.map(h => TYPES[typ].c30 ? S.c30Hit(h, rec.disc, c) : S.scoreHit(h, rec.disc, c)); }
  // Sammanfattning av en bana i en serie
  function laneSummary(s, b){
    const r = s.lanes[b]; if (!r) return null;
    if (s.typ === 'p15') {
      const parts = (r.series || []).filter(Boolean); if (!parts.length) return null;
      const mm = [].concat(...parts.map(recMm));
      return { text: String(parts.reduce((a, p) => a + p.total, 0)) + (parts.length < 3 ? ' (' + parts.length + '/3)' : ''), points: parts.reduce((a, p) => a + p.total, 0), gold: false, group: groupMm(mm), cal: parts[0].cal, c30: false, partial: parts.length < 3 };
    }
    if (s.typ === 'c30') return { text: r.inside + '/' + r.expected, hitsIn: r.inside, of: r.expected, gold: r.inside === 6 && r.expected === 6, group: groupMm(recMm(r)), cal: r.cal, c30: true };
    return { text: String(r.total), points: r.total, gold: r.total >= goldLimit(r.cal), group: groupMm(recMm(r)), cal: r.cal, c30: false };
  }
  const fmtMm = v => v == null ? '–' : Math.round(v) + ' mm';

  let msgKey = '';
  function renderScore(err){
    const s = editing ? editing.serie : cur(), d = editing ? editing.del : del, b = editing ? editing.bana : $('bana').value;
    if (!s) return;
    $('where').textContent = ['Bana ' + b, nameOf(lag, b), 'serie ' + s.nr + (s.typ === 'p15' ? ', del ' + (d + 1) : '')].filter(Boolean).join(', ');
    if (!disc) return;
    const c = current(), exp = expected();
    const px = disc.r / 100, g = groupMm(hits.map(h => ({ x: h.x / px, y: h.y / px })));
    const nx = c.sc.filter(x => x.isX).length;
    $('sum').textContent = isC30() ? c.inside + '/' + exp : c.total;
    const gold = isC30() ? (c.inside === 6 && exp === 6) : (s.typ === 'p5' && c.total >= goldLimit(cal()));
    $('chips').innerHTML = '';
    [hits.length + ' skott', nx ? nx + (nx > 1 ? ' innertior' : ' innertia') : '', g == null ? '' : 'träffbild ' + fmtMm(g), autoCal() ? calName(cal()) + (editing ? '' : ', bedömd') : ''].filter(Boolean).forEach(t => $('chips').appendChild(el('li', t)));
    if (gold) { const li = el('li'), lg = el('og-legend-item', 'Guldserie'); lg.setAttribute('type', 'gold'); li.appendChild(lg); $('chips').appendChild(li); }
    const msgs = [];
    if (err) msgs.push(['error', 'Hittade inte tavlan', err]);
    if (!editing && cover && cover.ring > 1 && !(isC30() && cover.mm >= S.C30_R + 5)) msgs.push(['info', `Bilden visar ring ${cover.ring}–10`, 'Har ett skott hamnat längre ut kommer det inte med. Lägg till det för hand.']);
    if (!editing && (s.typ === 'p15' ? partDone(s, b, d) : !!s.lanes[b])) msgs.push(['warning', `Bana ${b} har redan en sparad tavla i serie ${s.nr}`, 'Spara ersätter den.']);
    if (s.typ === 'p15' && d > 0 && !prev.length) msgs.push(['warning', `Del ${d} är inte sparad för den här banan`, 'Appen kan därför inte skilja gamla hål från nya.']);
    if (hits.length !== exp) msgs.push(['warning', hits.length < exp ? `Hittade ${hits.length} av ${exp} ${prev.length ? 'nya ' : ''}skott` : `Hittade ${hits.length} ${prev.length ? 'nya ' : ''}skott, väntade ${exp}`, hits.length < exp ? 'Lägg till det som saknas eller ta om bilden.' : 'Ta bort felaktiga träffar.']);
    if (c.unsure) msgs.push(['warning', `${c.unsure} skott sitter i samma hål`, 'De har streckad ring. Kontrollera att antalet stämmer.']);
    if (!msgs.length) msgs.push(['success', '', 'Allt ser rimligt ut.']);
    // Rita bara om när något ändrats, annars läser skärmläsaren upp samma sak om och om igen
    const key = JSON.stringify(msgs);
    if (key !== msgKey) { msgKey = key; $('msg').innerHTML = ''; msgs.forEach(m => $('msg').appendChild(note(...m))); }
    const order = isC30() ? (x => x.hit ? 1 : 0) : (x => x.score + (x.isX ? .5 : 0));
    const box = $('shots'), foc = document.activeElement && box.contains(document.activeElement) ? +document.activeElement.dataset.i : -1;
    box.innerHTML = '';
    c.sc.map((x, i) => ({ x, i })).sort((a, b2) => order(b2.x) - order(a.x)).forEach(({ x, i }) => {
      const r = el('og-shot-ring', shotLabelC(x, isC30())); r.setAttribute('selectable', ''); if (x.unsure) r.setAttribute('unsure', '');
      r.dataset.i = i; r.setAttribute('aria-pressed', i === sel);
      r.onclick = () => { sel = sel === i ? -1 : i; draw(); renderScore(); };
      box.appendChild(r); if (i === foc) r.focus();
    });
    $('del').disabled = sel < 0; $('moveHit').classList.toggle('hidden', sel < 0);
    $('zoomBtn').textContent = zoom.z > 1 ? 'Visa hela bilden' : 'Förstora bilden';
  }

  // ---------- Peka, lägg till, flytta ----------
  function toImg(e){ const r = $('cv').getBoundingClientRect(); return { x: view.x0 + (e.clientX - r.left) / r.width * view.size, y: view.y0 + (e.clientY - r.top) / r.height * view.size, scale: view.size / r.width }; }
  // Rättning: ett tryck markerar bara. Nya träffar läggs till först efter "+ Lägg till",
  // och en träff flyttas bara om den redan är markerad när man drar.
  function snapshot(){ undoStack.push(JSON.stringify(hits)); if (undoStack.length > 30) undoStack.shift(); $('undo').disabled = false; }
  function setAdd(on){ addMode = on; $('add').setAttribute('aria-pressed', on); $('add').textContent = on ? 'Avbryt tillägg' : 'Lägg till'; $('addHelp').classList.toggle('hidden', !on); $('cv').style.cursor = on ? 'crosshair' : 'default'; }
  function pinchState(){
    const [a, b] = [...pointers.values()], r = $('cv').getBoundingClientRect();
    const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
    return { d: Math.hypot(a.x - b.x, a.y - b.y), fx: (mx - r.left) / r.width, fy: (my - r.top) / r.height };
  }
  function zoomTo(z, fx, fy, ix, iy){
    // Håll bildpunkten (ix, iy) kvar under fingrarna (andel fx, fy av rutan)
    const b = view.base; z = Math.min(8, Math.max(1, z));
    const size = b.size / z;
    zoom = { z, cx: ix - fx * size + size / 2, cy: iy - fy * size + size / 2 };
    draw();
  }
  $('cv').addEventListener('pointerdown', e => {
    if (!view) return;
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.size === 2) {
      // Två fingrar: zooma, och avbryt det första fingrets markering eller flytt
      if (drag && drag.snap && undoStack.length) { hits = JSON.parse(undoStack.pop()); $('undo').disabled = !undoStack.length; }
      drag = null; pan = null; tapAt = null;
      const st = pinchState();
      pinch = { d0: st.d, z0: zoom.z, ix: view.x0 + st.fx * view.size, iy: view.y0 + st.fy * view.size };
      $('cv').setPointerCapture(e.pointerId);
      return;
    }
    if (pointers.size > 2) return;
    // Dubbeltryck (utan att lägga till): zooma in där, eller tillbaka till hela tavlan
    const now = Date.now();
    if (!addMode && tapAt && now - tapAt.t < 320 && Math.hypot(e.clientX - tapAt.x, e.clientY - tapAt.y) < 30) {
      tapAt = null; const r = $('cv').getBoundingClientRect(), fx = (e.clientX - r.left) / r.width, fy = (e.clientY - r.top) / r.height;
      if (zoom.z > 1) { resetZoom(); draw(); } else zoomTo(3, fx, fy, view.x0 + fx * view.size, view.y0 + fy * view.size);
      return;
    }
    tapAt = { t: now, x: e.clientX, y: e.clientY };
    const p = toImg(e), hitR = Math.max(cal() / 2 * disc.r / 100, 18 * p.scale);
    if (addMode) {
      snapshot(); hits.push({ x: p.x, y: p.y, manual: true }); sel = hits.length - 1; setAdd(false);
      draw(); renderScore(); return;
    }
    let best = -1, bd = Infinity;
    hits.forEach((h, i) => { const d = Math.hypot(h.x - p.x, h.y - p.y); if (d < hitR * 1.6 && d < bd) { bd = d; best = i; } });
    if (best >= 0 && best === sel) { drag = { i: best, sx: e.clientX, sy: e.clientY, moved: false, snap: false }; $('cv').setPointerCapture(e.pointerId); }
    else {
      sel = best;
      // Inzoomad: dra med ett finger på en tom yta för att flytta bilden
      if (best < 0 && zoom.z > 1) { pan = { sx: e.clientX, sy: e.clientY, cx: zoom.cx, cy: zoom.cy }; $('cv').setPointerCapture(e.pointerId); }
    }
    draw(); renderScore();
  });
  $('cv').addEventListener('pointermove', e => {
    if (pointers.has(e.pointerId)) pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pinch && pointers.size === 2) { const st = pinchState(); zoomTo(pinch.z0 * st.d / Math.max(10, pinch.d0), st.fx, st.fy, pinch.ix, pinch.iy); return; }
    if (pan) { const r = $('cv').getBoundingClientRect(), f = view.size / r.width; zoom.cx = pan.cx - (e.clientX - pan.sx) * f; zoom.cy = pan.cy - (e.clientY - pan.sy) * f; if (Math.hypot(e.clientX - pan.sx, e.clientY - pan.sy) > 6) tapAt = null; draw(); return; }
    if (!drag) return;
    if (Math.hypot(e.clientX - drag.sx, e.clientY - drag.sy) > 6) drag.moved = true;
    if (drag.moved) { if (!drag.snap) { snapshot(); drag.snap = true; } const p = toImg(e); hits[drag.i].x = p.x; hits[drag.i].y = p.y; hits[drag.i].merged = 0; hits[drag.i].adj = 0; draw(); renderScore(); }
  });
  function endPointer(e){
    pointers.delete(e.pointerId);
    if (pointers.size < 2) pinch = null;
    if (!pointers.size) { drag = null; pan = null; if (zoom.z < 1.05 && zoom.z !== 1) { resetZoom(); draw(); } }
  }
  $('cv').addEventListener('pointerup', endPointer);
  $('cv').addEventListener('pointercancel', endPointer);
  // Förstora utan att nypa: kring den valda träffen, annars kring mitten
  $('zoomBtn').onclick = () => { if (!view) return; if (zoom.z > 1) resetZoom(); else { const h = hits[sel] || { x: disc.cx, y: disc.cy }; zoomTo(3, .5, .5, h.x, h.y); } draw(); };
  // Lägga till och flytta träffar utan att peka på bilden
  $('addMid').onclick = () => { if (!disc) return; snapshot(); hits.push({ x: disc.cx, y: disc.cy, manual: true }); sel = hits.length - 1; setAdd(false); draw(); renderScore(); document.querySelector('[data-m=l]').focus(); };
  document.querySelectorAll('[data-m]').forEach(b => b.onclick = () => {
    const h = hits[sel]; if (!h) return; const mm = disc.r / 100, [dx, dy] = { l: [-1, 0], r: [1, 0], u: [0, -1], d: [0, 1] }[b.dataset.m];
    snapshot(); h.x += dx * mm; h.y += dy * mm; h.merged = 0; h.adj = 0; draw(); renderScore();
  });
  // Håll inne ögat: visa bara bilden så länge fingret ligger kvar
  const peekOn = e => { e.preventDefault(); peeking = true; $('peek').classList.add('on'); draw(); };
  const peekOff = () => { if (!peeking) return; peeking = false; $('peek').classList.remove('on'); draw(); };
  $('peek').addEventListener('pointerdown', peekOn);
  ['pointerup', 'pointercancel', 'pointerleave'].forEach(t => $('peek').addEventListener(t, peekOff));
  $('peek').addEventListener('contextmenu', e => e.preventDefault());
  $('peek').addEventListener('keydown', e => { if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); if (!peeking) peekOn(e); } });
  $('peek').addEventListener('keyup', e => { if (e.key === ' ' || e.key === 'Enter') peekOff(); });
  $('peek').addEventListener('blur', peekOff);
  $('del').onclick = () => { if (sel >= 0) { snapshot(); hits.splice(sel, 1); sel = -1; draw(); renderScore(); } };
  $('add').onclick = () => setAdd(!addMode);
  $('undo').onclick = () => { if (!undoStack.length) return; hits = JSON.parse(undoStack.pop()); sel = -1; $('undo').disabled = !undoStack.length; draw(); renderScore(); };
  $('rings').onclick = () => { showRings = !showRings; $('rings').textContent = showRings ? 'Dölj ringar' : 'Visa ringar'; draw(); };
  $('redo').onclick = () => { if (img) analyze(); };
  document.querySelectorAll('[data-n]').forEach(b => b.onclick = () => {
    if (!disc) return; const mm = disc.r / 100;
    ({ u: () => disc.cy -= 0.5 * mm, d: () => disc.cy += 0.5 * mm, l: () => disc.cx -= 0.5 * mm, r: () => disc.cx += 0.5 * mm, big: () => disc.r *= 1.005, small: () => disc.r /= 1.005 })[b.dataset.n]();
    draw(); renderScore();
  });

  // ---------- Spara ----------
  $('save').onclick = async () => {
    if (!disc) return;
    const s = editing ? editing.serie : cur(), d = editing ? editing.del : del, bana = editing ? editing.bana : $('bana').value;
    if (!s) return;
    const c = current();
    const half = view.size / 2, x0 = disc.cx - half, y0 = disc.cy - half, side = half * 2;
    const out = 900, f = out / side, crop = document.createElement('canvas');
    crop.width = out; crop.height = out;
    const g = crop.getContext('2d'); g.fillStyle = '#E4E1D6'; g.fillRect(0, 0, out, out);
    g.drawImage(img, x0, y0, side, side, 0, 0, out, out);
    const imgKey = [pass.start, lag, s.nr, bana, d].join('-');
    const rec = { inside: c.inside, expected: expected(), total: c.total, n: hits.length, at: Date.now(), cal: String(cal()), imgKey,
      disc: { cx: (disc.cx - x0) * f, cy: (disc.cy - y0) * f, r: disc.r * f },
      hits: hits.map(h => h.adj ? { x: (h.x - x0) * f, y: (h.y - y0) * f, adj: h.adj } : { x: (h.x - x0) * f, y: (h.y - y0) * f }) };
    await imgPut(imgKey, crop.toDataURL('image/jpeg', 0.75));
    if (s.typ === 'p15') { const row = s.lanes[bana] || { series: [] }; row.series[d] = rec; s.lanes[bana] = row; }
    else s.lanes[bana] = rec;
    savePass();
    const wasEditing = !!editing;
    const sm = laneSummary(s, bana);
    flash = ['success', 'Bana ' + bana + ' är sparad', s.typ === 'c30' ? sm.hitsIn + ' av ' + sm.of + ' träffar.' : sm.points + ' poäng.'];
    {
      closeResult();
      if (!wasEditing) {
        const nb = nextLane(s);
        if (nb) $('bana').value = nb;
        else if (s.typ === 'p15' && del < 2) { del++; $('bana').value = 1; }
      }
      renderSerie(); renderList();
      toTop();
      // Svep: efter sparad bana öppnas kameran igen för nästa bana
      if (fromVideo && !wasEditing && cur() && nextLane(cur())) openCam(); else fromVideo = false;
    }
  };

  // ---------- Resultatlista: en rad per bana, alla serier i passet ----------
  const rows = [];
  for (let b = 1; b <= 8; b++) { const r = el('og-lane-row'); r.setAttribute('layout', 'stacked'); r.addEventListener('click', () => { back0 = null; showLane(b); }); rows[b] = r; $('list').appendChild(r); }
  const ringOf = (s, x) => ({ nr: s.nr, type: s.typ === 'c30' ? 'c30' : 'precision', result: !x ? 'missing' : x.gold ? 'gold' : 'normal', value: x ? x.text.replace(/ \(.*\)/, '') : '' });
  function renderList(){
    const ss = series();
    $('listTitle').textContent = 'Skjutlag ' + lag; $('listCount').textContent = ss.length + (ss.length === 1 ? ' serie' : ' serier');
    for (let b = 1; b <= 8; b++) {
      const sums = ss.map(s => laneSummary(s, b)), prec = sums.filter(x => x && !x.c30), c30s = sums.filter(x => x && x.c30);
      const cals = [...new Set(sums.filter(Boolean).map(x => calShort(x.cal)))];
      const sub = [cals.join(', '), c30s.length ? 'C30 ' + c30s.reduce((a, x) => a + x.hitsIn, 0) + '/' + c30s.reduce((a, x) => a + x.of, 0) : ''].filter(Boolean).join(', ') || 'Inga resultat än';
      rows[b].data = { lane: b, name: nameOf(lag, b), sub, golds: sums.filter(x => x && x.gold).length, total: prec.length ? prec.reduce((a, x) => a + x.points, 0) : null, series: ss.map(s => ringOf(s, laneSummary(s, b))) };
    }
  }

  // ---------- Detaljvyer ----------
  let back = null, lastLane = 1, back0 = null; // back0: banans cell i seriekortet, om vyn öppnades därifrån
  function openDetail(sub, title, fill, onBack){
    $('dSub').textContent = sub; $('dTitle').textContent = title;
    $('dBody').innerHTML = ''; fill($('dBody')); back = onBack;
    if (!$('detail').open) $('detail').showModal();
    $('detail').scrollTop = 0; $('dTitle').focus();
  }
  function closeDetail(){ $('detail').close(); if (back0) $('laneCells').children[lastLane - 1].focus(); else rows[lastLane].focus(); }
  $('dBack').onclick = () => { if (back) back(); else closeDetail(); };
  $('detail').addEventListener('cancel', e => { e.preventDefault(); $('dBack').onclick(); });
  function dl(cls, items){ const d = el('dl', null, cls); items.forEach(([a, v]) => { const x = el('div'); x.append(el('dt', a), el('dd', v)); d.appendChild(x); }); return d; }

  function showLane(b){
    lastLane = b;
    openDetail('Skjutlag ' + lag + ', ' + fmtDate(pass.start), 'Bana ' + b, body => {
      const f = el('og-field'), inp = el('input'); f.setAttribute('label', 'Skyttens namn'); inp.id = 'nameIn'; inp.type = 'text'; inp.autocomplete = 'off'; inp.value = nameOf(lag, b);
      inp.oninput = () => { pass.names[lag] = pass.names[lag] || {}; pass.names[lag][b] = inp.value.trim(); savePass(); renderList(); };
      f.appendChild(inp); const nc = el('div', null, 'card'); nc.appendChild(f); body.appendChild(nc);
      const ss = series(), sums = ss.map(s => laneSummary(s, b));
      const prec = sums.filter(x => x && !x.c30), groups = sums.filter(x => x && x.group != null);
      const st = el('dl', null, 'stats');
      [['Precision', prec.length ? prec.reduce((a, x) => a + x.points, 0) : '–', prec.length + (prec.length === 1 ? ' serie' : ' serier')], ['Guld', sums.filter(x => x && x.gold).length, 'serier'], ['Bästa träffbild', groups.length ? fmtMm(Math.min(...groups.map(x => x.group))) : '–', 'centrum till centrum']].forEach(([a, v, c]) => { const x = el('div'); x.append(el('dt', a), el('dd', v), el('dd', c)); st.appendChild(x); });
      body.appendChild(st);
      const t = el('div', null, 'card');
      if (!ss.length) t.textContent = 'Inga serier i passet än.';
      ss.slice().reverse().forEach(s => {
        const x = laneSummary(s, b), o = ringOf(s, x);
        const r = el('button', null, 'srow'); r.type = 'button';
        const m = el('span', TYPES[s.typ].label + (x ? ', ' + calShort(x.cal) : ''));
        const v = el('og-series-ring'); v.setAttribute('type', o.type); v.setAttribute('result', o.result); v.setAttribute('value', o.value);
        r.append(el('strong', s.nr), m, v, el('span', x ? fmtMm(x.group) : ''));
        if (x) r.onclick = () => showSerie(b, s); else r.disabled = true;
        t.appendChild(r);
      });
      body.appendChild(t);
    }, closeDetail);
  }

  function drawThumb(cv, rec, typ){
    imgGet(rec.imgKey).then(src => {
      if (!src) return;
      cv.hidden = false;
      const im = new Image();
      im.onload = () => {
        cv.width = im.width; cv.height = im.height;
        const g = cv.getContext('2d'); g.drawImage(im, 0, 0);
        const c = parseFloat(rec.cal) || 5.6, px = rec.disc.r / 100, hr = Math.max(c / 2 * px, 7), c30 = TYPES[typ].c30;
        const gp = groupPair(rec.hits);
        if (gp) { g.beginPath(); g.moveTo(rec.hits[gp.i].x, rec.hits[gp.i].y); g.lineTo(rec.hits[gp.j].x, rec.hits[gp.j].y); g.lineWidth = 3; g.setLineDash([10, 6]); g.strokeStyle = '#F2A33A'; g.stroke(); g.setLineDash([]); }
        rec.hits.forEach(h => {
          const s = c30 ? S.c30Hit(h, rec.disc, c) : S.scoreHit(h, rec.disc, c);
          g.beginPath(); g.arc(h.x, h.y, hr, 0, Math.PI * 2); g.lineWidth = 3; g.strokeStyle = c30 ? (s.hit ? '#34C759' : '#FF453A') : '#F2A33A'; g.stroke();
          if (c30 && s.hit) return;
          const label = shotLabelC(s, c30); g.font = "700 24px 'Familjen Grotesk', sans-serif";
          const tw = g.measureText(label).width + 10, tx = h.x + hr + 3, ty = h.y - hr - 28;
          g.fillStyle = 'rgba(20,22,28,.85)'; g.fillRect(tx, ty, tw, 30); g.fillStyle = '#FFFFFF'; g.fillText(label, tx + 5, ty + 23);
        });
      };
      im.src = src;
    });
  }
  function serieCard(title, rec, typ, onEdit){
    const card = el('div', null, 'card');
    const sc = recScores(rec, typ), c30 = TYPES[typ].c30;
    const total = c30 ? sc.filter(s => s.hit).length + '/' + rec.expected : sc.reduce((a, s) => a + s.score, 0);
    const gold = c30 ? (rec.inside === 6 && rec.expected === 6) : (typ === 'p5' && rec.total >= goldLimit(rec.cal));
    const gmm = groupMm(recMm(rec)), c = parseFloat(rec.cal) || 5.6;
    const head = el('div', null, 'total'), left = el('div', null, 'left'), shots = el('div', null, 'shots');
    left.appendChild(el('h2', title));
    if (gold) { const l = el('og-legend-item', 'Guldserie'); l.setAttribute('type', 'gold'); left.appendChild(l); }
    const order = c30 ? (s => s.hit ? 1 : 0) : (s => s.score + (s.isX ? .5 : 0));
    sc.slice().sort((a, b) => order(b) - order(a)).forEach(s => { const r = el('og-shot-ring', shotLabelC(s, c30)); if (s.unsure) r.setAttribute('unsure', ''); shots.appendChild(r); });
    left.appendChild(shots); head.append(left, el('p', total, 'sum')); card.appendChild(head);
    card.appendChild(el('p', gmm == null ? 'Träffbild: för få skott.' : `Träffbild ${Math.round(gmm)} mm centrum till centrum (${Math.round(gmm + c)} mm ytterkant till ytterkant minus kalibern ${calName(rec.cal)}, ${String(c).replace('.', ',')} mm).`));
    if (!c30) card.appendChild(dl('tally', ['10x', '10', '9', '8', '7', '6', '5', '4', '3', '2', '1', 'Miss'].map(k => [k, sc.filter(s => shotLabelC(s, false) === k).length]).filter(([k, n]) => n || ['10x', '10', '9'].includes(k)).map(([k, n]) => [k, n + ' st'])));
    const cv = el('canvas', null, 'dcv'); cv.setAttribute('role', 'img'); cv.setAttribute('aria-label', 'Tavlan med träffar och träffbild'); cv.hidden = true; card.appendChild(cv);
    drawThumb(cv, rec, typ);
    const b = el('og-button', 'Rätta träffar'); b.setAttribute('full', ''); b.onclick = onEdit; card.appendChild(b);
    return card;
  }
  function showSerie(b, s){
    const r = s.lanes[b];
    openDetail('Bana ' + b + (nameOf(lag, b) ? ', ' + nameOf(lag, b) : '') + ', skjutlag ' + lag, 'Serie ' + s.nr + ', ' + lower(TYPES[s.typ].label), body => {
      if (s.typ === 'p15') {
        const sum = laneSummary(s, b);
        const tc = el('div', null, 'card'); tc.append(el('h2', 'Totalt ' + sum.text), el('p', 'Träffbild för alla skott: ' + fmtMm(sum.group) + ' centrum till centrum.')); body.appendChild(tc);
        (r.series || []).forEach((p, i) => { if (p) body.appendChild(serieCard('Del ' + (i + 1), p, s.typ, () => editSaved(s, b, i))); });
      } else body.appendChild(serieCard('Resultat', r, s.typ, () => editSaved(s, b, 0)));
    }, back0 ? closeDetail : () => showLane(b));
  }

  function editSaved(s, b, d){
    const rec = s.typ === 'p15' ? s.lanes[b].series[d] : s.lanes[b];
    $('detail').close();
    imgGet(rec.imgKey).then(src => {
      if (!src) { flash = ['error', 'Bilden finns inte kvar', 'Skanna tavlan igen.']; renderSerie(); toTop(); return; }
      const im = new Image();
      im.onload = () => {
        const c = document.createElement('canvas'); c.width = im.width; c.height = im.height; c.getContext('2d').drawImage(im, 0, 0);
        img = c; resetZoom(); editing = { serie: s, bana: b, del: d, typ: s.typ }; recCal = parseFloat(rec.cal) || null;
        disc = Object.assign({}, rec.disc); hits = rec.hits.map(h => h.adj ? { x: h.x, y: h.y, adj: h.adj } : { x: h.x, y: h.y }); sel = -1;
        loadPrev(); showResult(); draw(); renderScore();
      };
      im.src = src;
    });
  }

  // ---------- Skanna med video ----------
  // Videon används för att sikta. När tavlan är hittad, stor nog och stilla tas några bilder
  // i full videoupplösning, och den skarpaste analyseras som en vanlig bild.
  let stream = null, timer = null, history = [], capturing = false, fromVideo = false;
  const small = document.createElement('canvas');
  function camMsg(t){ if ($('camMsg').textContent !== t) $('camMsg').textContent = t; }
  function camHead(){ const b = $('bana').value, s = cur(); $('camLane').textContent = ['Bana ' + b, nameOf(lag, b), 'serie ' + s.nr + (s.typ === 'p15' ? ', del ' + (del + 1) : '')].filter(Boolean).join(', '); }
  async function openCam(){
    if (!cur()) return;
    camHead(); $('camRes').textContent = ''; camMsg('Startar kameran'); history = []; capturing = false;
    if (!$('camView').open) $('camView').showModal();
    $('camShot').focus();
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: 'environment' }, width: { ideal: 3840 }, height: { ideal: 2160 } } });
      const v = $('vid'); v.srcObject = stream; await v.play();
      timer = setInterval(tick, 300);
    } catch(e) {
      closeCam(); fromVideo = false; flash = ['error', 'Kameran kunde inte startas', 'Tillåt kameran för sidan i telefonens inställningar, eller tryck på Fotografera längre ner.']; renderSerie(); toTop();
    }
  }
  function closeCam(){
    clearInterval(timer); timer = null;
    if (stream) { stream.getTracks().forEach(t => t.stop()); stream = null; }
    if ($('camView').open) $('camView').close();
    const g = $('guide'); g.getContext('2d').clearRect(0, 0, g.width, g.height);
  }
  function drawGuide(q, vw, vh, good){
    const g = $('guide'), rect = $('vid').getBoundingClientRect(), dpr = window.devicePixelRatio || 1;
    g.width = rect.width * dpr; g.height = rect.height * dpr;
    const ctx = g.getContext('2d'); ctx.clearRect(0, 0, g.width, g.height);
    // videon visas med object-fit: contain, så att man ser exakt det som fotograferas
    const s = Math.min(g.width / vw, g.height / vh), ox = (g.width - vw * s) / 2, oy = (g.height - vh * s) / 2;
    ctx.lineWidth = 4 * dpr; ctx.setLineDash(good ? [] : [12 * dpr, 8 * dpr]);
    const col = good ? '#34C759' : '#F2A33A';
    if (q) {
      const cx = ox + q.cx * s, cy = oy + q.cy * s, px = q.r / 100 * s;
      // Den svarta ytan och hela tavlan (55 × 53 cm), beräknad från den svarta ytan
      ctx.strokeStyle = col; ctx.beginPath(); ctx.arc(cx, cy, q.r * s, 0, Math.PI * 2); ctx.stroke();
      ctx.lineWidth = 2 * dpr; ctx.beginPath(); ctx.arc(cx, cy, 250 * px, 0, Math.PI * 2); ctx.stroke();
      ctx.strokeRect(cx - 275 * px, cy - 265 * px, 550 * px, 530 * px);
    } else {
      // Ingen tavla hittad: visa var tavlan ska ligga
      ctx.strokeStyle = 'rgba(255,255,255,.75)';
      const W = Math.min(vw * 0.94, vh * 0.94 * 550 / 530) * s, H = W * 530 / 550;
      ctx.strokeRect(ox + vw * s / 2 - W / 2, oy + vh * s / 2 - H / 2, W, H);
      ctx.beginPath(); ctx.arc(ox + vw * s / 2, oy + vh * s / 2, W * 100 / 550, 0, Math.PI * 2); ctx.stroke();
    }
  }
  function tick(){
    const v = $('vid'); if (!v.videoWidth || capturing) return;
    const vw = v.videoWidth, vh = v.videoHeight, sc = 360 / Math.max(vw, vh);
    small.width = Math.round(vw * sc); small.height = Math.round(vh * sc);
    const sx = small.getContext('2d', { willReadFrequently: true }); sx.drawImage(v, 0, 0, small.width, small.height);
    const q0 = S.quickDisc(sx.getImageData(0, 0, small.width, small.height), 360);
    const q = q0 && q0.support > 0.35 ? { cx: q0.cx / sc, cy: q0.cy / sc, r: q0.r / sc, sharp: q0.sharp } : null;
    if (!q) { history = []; drawGuide(null, vw, vh, false); camMsg('Rikta mot tavlan så att hela den svarta ytan syns.'); $('camRes').textContent = ''; return; }
    // Man kan zooma in på den svarta ytan (skarpare hål) eller ta med hela tavlan (skott i ringarna 6–1).
    // Skalan bestäms av den svarta ytans kända storlek, 200 mm.
    const pxmm = q.r / 100;
    const blackInside = q.cx - 1.08 * q.r > 0 && q.cx + 1.08 * q.r < vw && q.cy - 1.08 * q.r > 0 && q.cy + 1.08 * q.r < vh;
    const cv = coverage(q, vw, vh);
    $('camRes').textContent = cv.ring <= 1 ? 'Hela tavlan syns' : 'Ring ' + cv.ring + '–10 syns';
    history.push(q); if (history.length > 4) history.shift();
    const steady = history.length >= 3 && history.every(h => Math.hypot(h.cx - q.cx, h.cy - q.cy) < q.r * 0.04 && Math.abs(h.r - q.r) < q.r * 0.04);
    let msg, good = false;
    if (!blackInside && 2.16 * q.r > Math.min(vw, vh)) msg = 'Backa lite, så att hela den svarta ytan syns.';
    else if (!blackInside) msg = 'Flytta mobilen så att hela den svarta ytan syns.';
    else if (pxmm < 4) msg = 'Gå närmare. Har alla skott hamnat i det svarta räcker det att den svarta ytan fyller bilden.';
    else if (!steady) msg = 'Håll still';
    else { good = true; msg = $('camAuto').checked ? 'Bra, tar bild' : 'Bra, ta bilden nu'; }
    drawGuide(q, vw, vh, good); camMsg(msg);
    if (good && $('camAuto').checked) capture();
  }
  async function capture(){
    if (capturing) return; capturing = true;
    const v = $('vid'); if (!v.videoWidth) { capturing = false; return; }
    camMsg('Tar bild');
    const frames = [];
    for (let i = 0; i < 4; i++) {
      const c = document.createElement('canvas'); c.width = v.videoWidth; c.height = v.videoHeight;
      c.getContext('2d').drawImage(v, 0, 0);
      const t = document.createElement('canvas'), k = 600 / Math.max(c.width, c.height); t.width = Math.round(c.width * k); t.height = Math.round(c.height * k);
      t.getContext('2d').drawImage(c, 0, 0, t.width, t.height);
      frames.push({ c, s: S.sharpness(t.getContext('2d').getImageData(0, 0, t.width, t.height), 600) });
      await new Promise(r => setTimeout(r, 110));
    }
    frames.sort((a, b) => b.s - a.s);
    if (navigator.vibrate) { try { navigator.vibrate(60); } catch(e){} }
    closeCam(); fromVideo = true;
    const c = frames[0].c, s = Math.min(1, 4000 / Math.max(c.width, c.height));
    const out = document.createElement('canvas'); out.width = Math.round(c.width * s); out.height = Math.round(c.height * s);
    out.getContext('2d').drawImage(c, 0, 0, out.width, out.height);
    img = out; editing = null; showResult();
    analyze();
  }
  $('vidBtn').onclick = openCam;
  const stopCam = () => { fromVideo = false; closeCam(); $('vidBtn').focus({ preventScroll: true }); };
  $('camClose').onclick = stopCam;
  $('camView').addEventListener('cancel', e => { e.preventDefault(); stopCam(); });
  $('camShot').onclick = () => capture();

  // ---------- Exempel: öppna sidan med ?exempel för att se ett ifyllt pass. Inget sparas. ----------
  function demoPass(){
    const p = newPass(), names = ['Anna Lind', 'Erik Norén', 'Karin Ek', 'Johan Berg', 'Sara Holm', '', 'Peter Åberg', 'Maria Dahl'];
    const cals = ['5.6', '9', '5.6', '9', '5.6', '5.6', '9', '5.6'];
    const pts = ['44 45 46 44 6/6 47 45 46', '40 42 41 43 5/6 39 42 44', '47 46 48 47 6/6 45 49 47', '39 41 38 40 4/6 42 41 40', '45 43 44 45 6/6 46 43 45', '36 40 37 39 3/6 41 40 38', '42 44 43 42 6/6 44 45 41', '44 46 45 46 5/6 44 47 -'];
    names.forEach((n, i) => { if (n) p.names[1][i + 1] = n; });
    const at = (mm, a) => ({ x: 450 + Math.cos(a) * mm * 2, y: 450 + Math.sin(a) * mm * 2 });
    for (let k = 0; k < 8; k++) {
      const s = { nr: k + 1, typ: k === 4 ? 'c30' : 'p5', start: Date.now(), lanes: {} };
      for (let b = 1; b <= 8; b++) {
        const v = pts[b - 1].split(' ')[k]; if (v === '-') continue;
        let hs; if (v.includes('/')) hs = Array.from({ length: 6 }, (_, i) => at(i < +v[0] ? 30 + i * 9 : 190, -2 + i));
        else { const t = +v, base = Math.floor(t / 5), more = t - base * 5; hs = Array.from({ length: 5 }, (_, i) => at((10 - base - (i < more ? 1 : 0)) * 25 + 14, b + k + i * 2.4)); }
        const rec = { expected: TYPES[s.typ].shots, n: hs.length, at: Date.now(), cal: cals[b - 1], imgKey: 'exempel', disc: { cx: 450, cy: 450, r: 200 }, hits: hs };
        const sc = recScores(rec, s.typ); rec.inside = sc.filter(x => x.hit).length; rec.total = sc.reduce((a, x) => a + (x.score || 0), 0); s.lanes[b] = rec;
      }
      p.lag[1].push(s);
    }
    return p;
  }

  if (DEMO) { pass = demoPass(); flash = ['info', 'Det här är ett exempel', 'Namn och resultat är påhittade och inget sparas.']; }
  setLag(1);
  // Spara appen i telefonen så att den startar även utan nät
  if ('serviceWorker' in navigator) { try { navigator.serviceWorker.register('./sw.js').catch(() => {}); } catch(e){} }
})();
