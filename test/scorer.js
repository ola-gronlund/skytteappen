// Skytteappen – bildanalys av precisionstavla (svart spegel = ring 7, diameter 200 mm)
// Ren JavaScript utan beroenden. Fungerar både i webbläsaren och i Node.
(function (root) {
  const RING_STEP_MM = 25;      // varje ring är 25 mm bredare i radie
  const BLACK_RADIUS_MM = 100;  // ring 7 = svarta ytans kant
  const X_RADIUS_MM = 12.5;     // innertia

  // ---------- Hjälpfunktioner ----------
  function toGray(img, maxDim) {
    const s = Math.min(1, maxDim / Math.max(img.width, img.height));
    const w = Math.round(img.width * s), h = Math.round(img.height * s);
    const g = new Float32Array(w * h);
    const sx = img.width / w, sy = img.height / h;
    for (let y = 0; y < h; y++) {
      const y0 = Math.floor(y * sy), y1 = Math.max(y0 + 1, Math.floor((y + 1) * sy));
      for (let x = 0; x < w; x++) {
        const x0 = Math.floor(x * sx), x1 = Math.max(x0 + 1, Math.floor((x + 1) * sx));
        let sum = 0, n = 0;
        for (let yy = y0; yy < y1; yy++) for (let xx = x0; xx < x1; xx++) {
          const i = (yy * img.width + xx) * 4;
          sum += 0.299 * img.data[i] + 0.587 * img.data[i + 1] + 0.114 * img.data[i + 2]; n++;
        }
        g[y * w + x] = sum / n;
      }
    }
    return { g, w, h, scale: s };
  }

  function otsu(g) {
    const hist = new Array(256).fill(0);
    for (let i = 0; i < g.length; i++) hist[Math.min(255, Math.max(0, g[i] | 0))]++;
    let sum = 0; for (let i = 0; i < 256; i++) sum += i * hist[i];
    let sumB = 0, wB = 0, best = 0, t = 128;
    for (let i = 0; i < 256; i++) {
      wB += hist[i]; if (!wB) continue;
      const wF = g.length - wB; if (!wF) break;
      sumB += i * hist[i];
      const mB = sumB / wB, mF = (sum - sumB) / wF;
      const v = wB * wF * (mB - mF) * (mB - mF);
      if (v > best) { best = v; t = i; }
    }
    return t;
  }

  // Integralbild för snabb lokal medelvärdesberäkning
  function integral(g, w, h) {
    const I = new Float64Array((w + 1) * (h + 1));
    for (let y = 0; y < h; y++) {
      let row = 0;
      for (let x = 0; x < w; x++) {
        row += g[y * w + x];
        I[(y + 1) * (w + 1) + x + 1] = I[y * (w + 1) + x + 1] + row;
      }
    }
    return I;
  }
  function boxMean(I, w, h, x, y, r) {
    const x0 = Math.max(0, x - r), y0 = Math.max(0, y - r);
    const x1 = Math.min(w, x + r + 1), y1 = Math.min(h, y + r + 1);
    const W = w + 1;
    const s = I[y1 * W + x1] - I[y0 * W + x1] - I[y1 * W + x0] + I[y0 * W + x0];
    return s / ((x1 - x0) * (y1 - y0));
  }

  function circleFrom3(a, b, c) {
    const d = 2 * (a[0] * (b[1] - c[1]) + b[0] * (c[1] - a[1]) + c[0] * (a[1] - b[1]));
    if (Math.abs(d) < 1e-9) return null;
    const a2 = a[0] * a[0] + a[1] * a[1], b2 = b[0] * b[0] + b[1] * b[1], c2 = c[0] * c[0] + c[1] * c[1];
    const cx = (a2 * (b[1] - c[1]) + b2 * (c[1] - a[1]) + c2 * (a[1] - b[1])) / d;
    const cy = (a2 * (c[0] - b[0]) + b2 * (a[0] - c[0]) + c2 * (b[0] - a[0])) / d;
    return { cx, cy, r: Math.hypot(a[0] - cx, a[1] - cy) };
  }

  // Minstakvadratanpassning av cirkel (Kåsa)
  function fitCircle(pts) {
    let sx = 0, sy = 0, sxx = 0, syy = 0, sxy = 0, sxz = 0, syz = 0, sz = 0;
    const n = pts.length;
    for (const [x, y] of pts) {
      const z = x * x + y * y;
      sx += x; sy += y; sxx += x * x; syy += y * y; sxy += x * y; sxz += x * z; syz += y * z; sz += z;
    }
    // Lös [sxx sxy sx; sxy syy sy; sx sy n] [A B C] = [sxz syz sz]
    const M = [[sxx, sxy, sx, sxz], [sxy, syy, sy, syz], [sx, sy, n, sz]];
    for (let i = 0; i < 3; i++) {
      let p = i; for (let k = i + 1; k < 3; k++) if (Math.abs(M[k][i]) > Math.abs(M[p][i])) p = k;
      [M[i], M[p]] = [M[p], M[i]];
      for (let k = 0; k < 3; k++) if (k !== i) {
        const f = M[k][i] / M[i][i];
        for (let j = i; j < 4; j++) M[k][j] -= f * M[i][j];
      }
    }
    const A = M[0][3] / M[0][0], B = M[1][3] / M[1][1], C = M[2][3] / M[2][2];
    const cx = A / 2, cy = B / 2;
    return { cx, cy, r: Math.sqrt(C + cx * cx + cy * cy) };
  }

  // Startgissning för den svarta ytan: den största runda mörka fläcken som inte når bildkanten.
  // (Bakgrunden runt tavlan kan också vara mörk, så tyngdpunkten av alla mörka pixlar räcker inte.)
  function seedDisc(G, T) {
    const { g, w, h } = G;
    const f = Math.max(1, Math.ceil(Math.max(w, h) / 240)), sw = Math.floor(w / f), sh = Math.floor(h / f);
    const s = new Uint8Array(sw * sh);
    for (let y = 0; y < sh; y++) for (let x = 0; x < sw; x++) {
      let sum = 0;
      for (let yy = 0; yy < f; yy++) for (let xx = 0; xx < f; xx++) sum += g[(y * f + yy) * w + x * f + xx];
      s[y * sw + x] = sum / (f * f) < T ? 1 : 0;
    }
    const lab = new Int32Array(sw * sh); let best = null, id = 0;
    for (let i0 = 0; i0 < sw * sh; i0++) {
      if (!s[i0] || lab[i0]) continue;
      id++; const st = [i0]; lab[i0] = id;
      let n = 0, minx = sw, maxx = 0, miny = sh, maxy = 0;
      while (st.length) {
        const j = st.pop(), x = j % sw, y = (j / sw) | 0; n++;
        if (x < minx) minx = x; if (x > maxx) maxx = x; if (y < miny) miny = y; if (y > maxy) maxy = y;
        if (x > 0 && s[j - 1] && !lab[j - 1]) { lab[j - 1] = id; st.push(j - 1); }
        if (x < sw - 1 && s[j + 1] && !lab[j + 1]) { lab[j + 1] = id; st.push(j + 1); }
        if (y > 0 && s[j - sw] && !lab[j - sw]) { lab[j - sw] = id; st.push(j - sw); }
        if (y < sh - 1 && s[j + sw] && !lab[j + sw]) { lab[j + sw] = id; st.push(j + sw); }
      }
      if (minx === 0 || miny === 0 || maxx === sw - 1 || maxy === sh - 1) continue;
      const bw = maxx - minx + 1, bh = maxy - miny + 1;
      if (bw < 12 || bh < 12 || bw / bh > 1.3 || bh / bw > 1.3) continue;
      const r = (bw + bh) / 4, fill = n / (Math.PI * r * r);
      if (fill < 0.6 || fill > 1.15) continue;
      if (!best || n > best.n) best = { n, cx: (minx + maxx + 1) / 2 * f, cy: (miny + maxy + 1) / 2 * f, r: r * f };
    }
    return best;
  }

  // ---------- 1. Hitta svarta ytan ----------
  function findBlackDisc(G) {
    const { g, w, h } = G;
    const T = otsu(g);
    let cnt = 0, mx = 0, my = 0, light = [];
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const v = g[y * w + x];
      if (v < T) { cnt++; mx += x; my += y; } else light.push(v);
    }
    if (cnt < 100) return null;
    light.sort((a, b) => a - b);
    const paper = light[Math.floor(light.length * 0.6)] || 200;
    const lightT = T + 0.45 * (paper - T);
    let cx0 = mx / cnt, cy0 = my / cnt;
    let R0 = Math.sqrt(cnt / Math.PI);
    const sd = seedDisc(G, T);
    if (sd) { cx0 = sd.cx; cy0 = sd.cy; R0 = sd.r; }
    const run = Math.max(4, Math.round(R0 * 0.04));
    const pts = [];
    const N = 720;
    for (let a = 0; a < N; a++) {
      const t = (a / N) * 2 * Math.PI, dx = Math.cos(t), dy = Math.sin(t);
      for (let r = Math.round(R0 * 0.55); r < R0 * 1.7; r++) {
        const x = Math.round(cx0 + dx * r), y = Math.round(cy0 + dy * r);
        if (x < 1 || y < 1 || x >= w - 1 || y >= h - 1) break;
        if (g[y * w + x] < lightT) continue;
        // Kräv en längre ljus sträcka (pappret), inte en tunn vit ringlinje
        let ok = true;
        for (let k = 1; k <= run; k++) {
          const xx = Math.round(cx0 + dx * (r + k)), yy = Math.round(cy0 + dy * (r + k));
          if (xx < 0 || yy < 0 || xx >= w || yy >= h) { ok = false; break; }
          if (g[yy * w + xx] < lightT) { ok = false; break; }
        }
        // ... och mörkt precis innanför
        if (ok) {
          let dark = 0;
          for (let k = 2; k <= run; k++) {
            const xx = Math.round(cx0 - dx * 0 + dx * (r - k)), yy = Math.round(cy0 + dy * (r - k));
            if (g[yy * w + xx] < T) dark++;
          }
          if (dark >= (run - 1) * 0.7) pts.push([x - dx * 0.5, y - dy * 0.5]);
          break;
        }
      }
    }
    if (pts.length < 30) return null;
    // RANSAC
    let best = null, bestIn = [];
    let seed = 12345; const rnd = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
    for (let it = 0; it < 400; it++) {
      const c = circleFrom3(pts[(rnd() * pts.length) | 0], pts[(rnd() * pts.length) | 0], pts[(rnd() * pts.length) | 0]);
      if (!c || c.r < R0 * 0.5 || c.r > R0 * 2) continue;
      const tol = c.r * 0.008 + 1;
      const inl = pts.filter(p => Math.abs(Math.hypot(p[0] - c.cx, p[1] - c.cy) - c.r) < tol);
      if (inl.length > bestIn.length) { best = c; bestIn = inl; }
    }
    if (!best) return null;
    let c = fitCircle(bestIn);
    const inl2 = pts.filter(p => Math.abs(Math.hypot(p[0] - c.cx, p[1] - c.cy) - c.r) < c.r * 0.006 + 1);
    if (inl2.length > 20) c = fitCircle(inl2);
    return { cx: c.cx, cy: c.cy, r: c.r, T, paper, support: inl2.length / N };
  }

  // ---------- 1b. Förfina med de vita ringlinjerna (25, 50, 75 mm) ----------
  function ransacCircle(pts, Rguess) {
    if (pts.length < 20) return null;
    let best = null, bestIn = [];
    let seed = 987; const rnd = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
    for (let it = 0; it < 300; it++) {
      const c = circleFrom3(pts[(rnd() * pts.length) | 0], pts[(rnd() * pts.length) | 0], pts[(rnd() * pts.length) | 0]);
      if (!c || c.r < Rguess * 0.8 || c.r > Rguess * 1.2) continue;
      const tol = Math.max(1.5, c.r * 0.01);
      const inl = pts.filter(p => Math.abs(Math.hypot(p[0] - c.cx, p[1] - c.cy) - c.r) < tol);
      if (inl.length > bestIn.length) { best = c; bestIn = inl; }
    }
    if (!best || bestIn.length < 20) return null;
    const c = fitCircle(bestIn);
    c.n = bestIn.length;
    return c;
  }

  function refineWithRings(G, disc, navy) {
    const { g, w, h } = G;
    let cx = disc.cx, cy = disc.cy, px = disc.r / BLACK_RADIUS_MM;
    const brightT = navy + 0.45 * (disc.paper - navy);
    let rings = [];
    for (const win of [0.07, 0.035]) {
      rings = [];
      for (const Rmm of [25, 50, 75]) {
        const pts = [];
        const N = 540;
        for (let a = 0; a < N; a++) {
          const t = (a / N) * 2 * Math.PI, dx = Math.cos(t), dy = Math.sin(t);
          const r0 = Rmm * px * (1 - win), r1 = Rmm * px * (1 + win);
          let bestV = -1, bestR = 0;
          for (let r = r0; r <= r1; r += 0.5) {
            const x = Math.round(cx + dx * r), y = Math.round(cy + dy * r);
            if (x < 0 || y < 0 || x >= w || y >= h) { bestV = -1; break; }
            const v = g[y * w + x];
            if (v > bestV) { bestV = v; bestR = r; }
          }
          if (bestV < brightT) continue;
          // En tunn linje: mörkt 1,5 mm på båda sidor
          const off = 1.5 * px;
          const xa = Math.round(cx + dx * (bestR - off)), ya = Math.round(cy + dy * (bestR - off));
          const xb = Math.round(cx + dx * (bestR + off)), yb = Math.round(cy + dy * (bestR + off));
          if (xa < 0 || ya < 0 || xb < 0 || yb < 0 || xa >= w || xb >= w || ya >= h || yb >= h) continue;
          if (g[ya * w + xa] > navy + 40 || g[yb * w + xb] > navy + 40) continue;
          pts.push([cx + dx * bestR, cy + dy * bestR]);
        }
        const c = ransacCircle(pts, Rmm * px);
        if (c) rings.push({ Rmm, c });
      }
      if (!rings.length) break;
      // Väg ihop: centrum från ringarna, skala från förhållandet radie/mm
      let wsum = 0, ncx = 0, ncy = 0, npx = 0;
      for (const { Rmm, c } of rings) {
        const wt = c.n * Rmm;
        ncx += c.cx * wt; ncy += c.cy * wt; npx += (c.r / Rmm) * wt; wsum += wt;
      }
      cx = ncx / wsum; cy = ncy / wsum; px = npx / wsum;
    }
    return { cx, cy, r: px * BLACK_RADIUS_MM, rings: rings.map(x => ({ Rmm: x.Rmm, n: x.c.n })) };
  }

  // ---------- 2. Hitta hål ----------
  function discNavy(G, disc) {
    const { g, w, h } = G; const vals = [];
    const step = Math.max(1, Math.round(disc.r / 150));
    for (let y = Math.max(0, Math.floor(disc.cy - disc.r)); y < Math.min(h, disc.cy + disc.r); y += step)
      for (let x = Math.max(0, Math.floor(disc.cx - disc.r)); x < Math.min(w, disc.cx + disc.r); x += step) {
        if (Math.hypot(x - disc.cx, y - disc.cy) > disc.r * 0.95) continue;
        const v = g[y * w + x]; if (v < disc.T) vals.push(v);
      }
    vals.sort((a, b) => a - b);
    return vals[Math.floor(vals.length / 2)] || 60;
  }

  // Tryck på det ljusa pappret utanför den svarta ytan (siffror 6 och 5, logotyper nere till vänster), i mm från mitten
  // [x, y, radie, 1 = bara större fläckar än ett hål (en rund logotyp)]
  const PRINT_ZONES = [[-63,112,15,1],[-100,108,18],[-107,-105,18],[-108,92,18],[109,87,16]];
  for (const rr of [112.5, 137.5, 162.5, 187.5, 212.5, 237.5]) PRINT_ZONES.push([0, rr, 10], [0, -rr, 10], [rr, 0, 10], [-rr, 0, 10]);
  function inPrint(x, y, big) {
    if (Math.hypot(x, y) < 104) return false;
    // Ringsiffrorna står längs axlarna utanför den svarta ytan
    if (Math.abs(x) < 9 || Math.abs(y) < 9) return true;
    // Små markeringsstreck vid axlarnas ändar, utanför ettan
    if (Math.hypot(x, y) > 240 && (Math.abs(x) < 22 || Math.abs(y) < 22)) return true;
    // Logotyperna är större än ett hål: ett litet hål i samma område räknas
    return PRINT_ZONES.some(([zx, zy, zr, onlyBig]) => (big || !onlyBig) && Math.hypot(x - zx, y - zy) < zr);
  }

  function findHoles(G, disc, navy, opts) {
    const { g, w, h } = G;
    const px = disc.r / BLACK_RADIUS_MM;
    // Sök över hela tavlan ut till ring 1 (250 mm) plus en kulradie
    const maxR = px * (opts.maxRadiusMm || 256);
    const coreT = navy * opts.coreRatio;
    const x0 = Math.max(0, Math.floor(disc.cx - maxR)), x1 = Math.min(w, Math.ceil(disc.cx + maxR));
    const y0 = Math.max(0, Math.floor(disc.cy - maxR)), y1 = Math.min(h, Math.ceil(disc.cy + maxR));
    const core = new Uint8Array(w * h);
    const I = integral(g, w, h), bgR = Math.max(4, Math.round(8 * px)), sr = Math.round(0.3 * px);
    // Integralbilder för bara de ljusa pixlarna (pappret), så att ett hål eller den svarta ytan inte drar ner bakgrunden
    const T = disc.T, lm = new Float32Array(w * h), lv = new Float32Array(w * h);
    for (let i = 0; i < w * h; i++) if (g[i] >= T) { lm[i] = 1; lv[i] = g[i]; }
    const IL = integral(lm, w, h), IV = integral(lv, w, h);
    const inner = (BLACK_RADIUS_MM - 1.5) * px, outer = (BLACK_RADIUS_MM + 1.5) * px;
    const lightBR = Math.max(4, Math.round(8 * px));
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
      const d = Math.hypot(x - disc.cx, y - disc.cy);
      if (d > maxR) continue;
      const raw = g[y * w + x];
      if (d < inner) {
        // Svarta ytan
        if (raw >= coreT * 1.6) continue;
        const v = sr > 0 ? boxMean(I, w, h, x, y, sr) : raw;
        const bg = Math.max(navy * 0.6, boxMean(I, w, h, x, y, bgR));
        const deepT = Math.min(bg * 0.25, 30);
        if (raw < deepT) core[y * w + x] = 2;
        else if (v < bg * opts.coreRatio) core[y * w + x] = 1;
        continue;
      }
      // Ljusa pappret (och gränsen mot den svarta ytan): jämför med papprets egen ljushet
      if (raw >= T) continue;
      const frac = boxMean(IL, w, h, x, y, lightBR);
      if (frac < 0.45) continue; // mörk bakgrund utanför tavlan eller den svarta ytan
      const bgL = boxMean(IV, w, h, x, y, lightBR) / frac;
      const v = sr > 0 ? boxMean(I, w, h, x, y, sr) : raw;
      if (d < outer) {
        // Precis vid kanten: bara pixlar som är mörkare än trycket räknas
        if (raw < Math.min(navy * 0.6, bgL * 0.3)) core[y * w + x] = 2;
        continue;
      }
      if (raw < bgL * 0.4) core[y * w + x] = 2;
      else if (v < bgL * 0.62) core[y * w + x] = 1;
    }
    // Slå ihop fragment: dilatera ca 1 mm
    const dr = Math.max(1, Math.round(1.0 * px));
    const tmp = new Uint8Array(w * h), dil = new Uint8Array(w * h);
    for (let y = y0; y < y1; y++) { let last = -1e9; for (let x = x0; x < x1; x++) { if (core[y * w + x]) last = x; if (x - last <= dr) tmp[y * w + x] = 1; } last = 1e9; for (let x = x1 - 1; x >= x0; x--) { if (core[y * w + x]) last = x; if (last - x <= dr) tmp[y * w + x] = 1; } }
    for (let x = x0; x < x1; x++) { let last = -1e9; for (let y = y0; y < y1; y++) { if (tmp[y * w + x]) last = y; if (y - last <= dr) dil[y * w + x] = 1; } last = 1e9; for (let y = y1 - 1; y >= y0; y--) { if (tmp[y * w + x]) last = y; if (last - y <= dr) dil[y * w + x] = 1; } }
    const lab = new Int32Array(w * h), comps = [], stack = [];
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
      const i = y * w + x;
      if (!dil[i] || lab[i]) continue;
      const id = comps.length + 1;
      const pts = []; let n = 0, sx = 0, sy = 0, sxx = 0, syy = 0, sxy = 0, deep = 0, coreN = 0, minx = x, maxx = x, miny = y, maxy = y;
      stack.push(i); lab[i] = id;
      while (stack.length) {
        const j = stack.pop(), jx = j % w, jy = (j / w) | 0;
        n++; if (core[j]) { coreN++; pts.push(jx, jy); sx += jx; sy += jy; sxx += jx * jx; syy += jy * jy; sxy += jx * jy; if (core[j] === 2) deep++; }
        if (jx < minx) minx = jx; if (jx > maxx) maxx = jx; if (jy < miny) miny = jy; if (jy > maxy) maxy = jy;
        if (jx > x0 && !lab[j - 1] && dil[j - 1]) { lab[j - 1] = id; stack.push(j - 1); }
        if (jx < x1 - 1 && !lab[j + 1] && dil[j + 1]) { lab[j + 1] = id; stack.push(j + 1); }
        if (jy > y0 && !lab[j - w] && dil[j - w]) { lab[j - w] = id; stack.push(j - w); }
        if (jy < y1 - 1 && !lab[j + w] && dil[j + w]) { lab[j + w] = id; stack.push(j + w); }
      }
      if (!coreN) continue;
      const mx = sx / coreN, my = sy / coreN;
      const cxx = sxx / coreN - mx * mx, cyy = syy / coreN - my * my, cxy = sxy / coreN - mx * my;
      const tr = cxx + cyy, det = cxx * cyy - cxy * cxy, q = Math.sqrt(Math.max(0, tr * tr / 4 - det));
      comps.push({ pts, n, coreN, deep, x: mx, y: my, l1: tr / 2 + q, l2: Math.max(tr / 2 - q, 1e-6), ang: 0.5 * Math.atan2(2 * cxy, cxx - cyy), bw: (maxx - minx + 1) / px, bh: (maxy - miny + 1) / px });
    }
    const mm2 = px * px;
    // Typisk hålstorlek från runda, tydliga hål i den svarta ytan (används för att skilja hål från större tryck)
    const preC = comps.filter(c => c.n / mm2 > 8 && c.n / mm2 < 400 && c.deep > 0.6 * c.coreN && c.deep / mm2 > 1 && Math.sqrt(c.l1 / c.l2) < 1.5 && Math.hypot(c.x - disc.cx, c.y - disc.cy) < inner).map(c => c.coreN).sort((a, b) => a - b);
    const dS0 = preC.length >= 2 ? 2 * Math.sqrt(preC[Math.floor(preC.length / 2)] / mm2 / Math.PI) : opts.caliber * 0.65;
    const cand = comps.filter(c => {
      const areaMm = c.n / mm2, deepMm = c.deep / mm2;
      const elong = Math.sqrt(c.l1 / c.l2);
      if (inPrint((c.x - disc.cx) / px, (c.y - disc.cy) / px, Math.max(c.bw, c.bh) > 1.6 * dS0 + 1.5)) return false;
      const light = Math.hypot(c.x - disc.cx, c.y - disc.cy) > outer;
      return areaMm > (light ? 5 : 8) && areaMm < 400 && (light || c.coreN > 0.08 * c.n) && deepMm > 1.0 && deepMm > (light ? 0.3 : 0.45) * c.coreN / mm2 && elong < 3.5 && Math.max(c.bw, c.bh) < opts.caliber * 4;
    });
    // Storleksgräns från ett typiskt hål i bilden, och stora klumpar måste vara mörka rakt igenom
    // (överlappande hål är det, men ett hål ihopvuxet med en lapps skuggkant är det inte). De som faller bort får en ny chans nedan.
    {
      const rcs = cand.filter(c => Math.sqrt(c.l1 / c.l2) < 1.5).map(c => c.coreN).sort((a, b) => a - b);
      if (rcs.length >= 2) {
        const sc = rcs[Math.floor(rcs.length / 2)], dS = 2 * Math.sqrt(sc / mm2 / Math.PI);
        for (let i = cand.length - 1; i >= 0; i--) {
          const c = cand[i];
          const light = Math.hypot(c.x - disc.cx, c.y - disc.cy) > outer;
          if (Math.max(c.bw, c.bh) > 6 * dS + 3 || (c.coreN > 2 * sc && c.deep < 0.65 * c.coreN)) cand.splice(i, 1);
          // På det ljusa pappret sitter hålen oftast var för sig: långa eller stora fläckar är skuggor från lappar
          else if (light && (Math.sqrt(c.l1 / c.l2) > 2.5 || Math.max(c.bw, c.bh) > 3.5 * dS + 3)) cand.splice(i, 1);
        }
      }
    }
    // Ett hål som ligger an mot en lapp kan växa ihop med lappens skuggkant till en lång form.
    // Leta då efter en rund, riktigt mörk kärna inuti formen.
    {
      const okDeep = cand.filter(c => Math.sqrt(c.l1 / c.l2) < 1.5).map(c => c.deep).sort((a, b) => a - b);
      const sDeep = okDeep.length ? okDeep[Math.floor(okDeep.length / 2)] : Math.PI * Math.pow(opts.caliber * 0.3, 2) * mm2;
      for (const c of comps) {
        if (cand.includes(c) || c.deep < sDeep * 0.4 || c.n / mm2 > 1500) continue;
        if (inPrint((c.x - disc.cx) / px, (c.y - disc.cy) / px, true)) continue;
        if (c.deep < 0.6 * c.coreN) continue;
        const P = c.pts, set = new Map();
        for (let q = 0; q < P.length; q += 2) { const i = P[q + 1] * w + P[q]; if (core[i] === 2) set.set(i, 0); }
        let bid = 0;
        for (const [i0, l0] of set) {
          if (l0) continue;
          bid++; const st = [i0]; set.set(i0, bid);
          let n = 0, sx = 0, sy = 0, sxx = 0, syy = 0, sxy = 0, pts = [];
          while (st.length) {
            const j = st.pop(), jx = j % w, jy = (j / w) | 0;
            n++; sx += jx; sy += jy; sxx += jx * jx; syy += jy * jy; sxy += jx * jy; pts.push(jx, jy);
            for (const nb of [j - 1, j + 1, j - w, j + w]) if (set.get(nb) === 0) { set.set(nb, bid); st.push(nb); }
          }
          if (n < sDeep * 0.4 || n > sDeep * 2.5) continue;
          const mx = sx / n, my = sy / n, cxx = sxx / n - mx * mx, cyy = syy / n - my * my, cxy = sxy / n - mx * my;
          const tr = cxx + cyy, det = cxx * cyy - cxy * cxy, qq = Math.sqrt(Math.max(0, tr * tr / 4 - det));
          const l1 = tr / 2 + qq, l2 = Math.max(tr / 2 - qq, 1e-6);
          if (Math.sqrt(l1 / l2) > 1.8) continue;
          cand.push({ pts, n: n * 2.5, coreN: n, deep: n, x: mx, y: my, l1, l2, ang: 0, bw: 0, bh: 0, sub: true });
        }
      }
    }
    // Ljusa ytan: ett hål har papper runt sig. Mitt i en mörk lapp eller utanför tavlan finns inget papper.
    for (let i = cand.length - 1; i >= 0; i--) {
      const c = cand[i], d = Math.hypot(c.x - disc.cx, c.y - disc.cy);
      if (d > outer && boxMean(IL, w, h, Math.round(c.x), Math.round(c.y), lightBR) < 0.45) cand.splice(i, 1);
    }
    const roundAreas = cand.filter(c => Math.sqrt(c.l1 / c.l2) < 1.5).map(c => c.n).sort((a, b) => a - b);
    let single = roundAreas.length >= 2 ? roundAreas[Math.floor(roundAreas.length / 2)] : Math.PI * Math.pow(opts.caliber / 2 + 1, 2) * mm2;
    const roundCores = cand.filter(c => Math.sqrt(c.l1 / c.l2) < 1.5).map(c => c.coreN).sort((a, b) => a - b);
    const singleCore = roundCores.length >= 2 ? roundCores[Math.floor(roundCores.length / 2)] : 0;
    const hits = [];
    for (const c of cand) {
      const elong = Math.sqrt(c.l1 / c.l2);
      const kE = elong < 2.1 ? 1 : elong < 3.0 ? 2 : 3;
      const kA = Math.max(1, Math.round(c.n / single));
      let k = Math.min(kE, Math.max(kA, kE > 1 ? 2 : 1));
      // Ett avlångt hål som inte är större än ett vanligt hål är ett trasigt hål (t.ex. med en pappersflik), inte två skott
      if (k > 1 && c.n < single * 1.35 && (!singleCore || c.coreN < singleCore * 1.35)) k = 1;
      // Ett stort, runt hål kan vara flera skott i samma hål: jämför den mörka kärnan med ett enskilt hål
      // Överlappande hål river upp mer papper än enskilda, så kärnan växer snabbare än antalet skott: räkna med roten ur förhållandet
      if (singleCore) { const kC = Math.round(Math.sqrt(c.coreN / singleCore)); if (kC >= 2) k = Math.max(k, Math.min(4, kC)); }
      if (k === 1) { hits.push({ x: c.x, y: c.y }); continue; }
      // Dela upp hålet med k-means på kärnans pixlar, startat längs huvudaxeln
      const half = Math.sqrt(c.l1) * 1.1, cs = [];
      for (let i = 0; i < k; i++) { const t = (i / (k - 1) - 0.5) * 2 * half; cs.push([c.x + Math.cos(c.ang) * t, c.y + Math.sin(c.ang) * t]); }
      const P = c.pts, np = P.length / 2;
      for (let it = 0; it < 12; it++) {
        const acc = cs.map(() => [0, 0, 0]);
        for (let q = 0; q < np; q++) {
          const px0 = P[2 * q], py0 = P[2 * q + 1];
          let bi = 0, bd = Infinity;
          for (let i = 0; i < k; i++) { const d = (px0 - cs[i][0]) ** 2 + (py0 - cs[i][1]) ** 2; if (d < bd) { bd = d; bi = i; } }
          acc[bi][0] += px0; acc[bi][1] += py0; acc[bi][2]++;
        }
        acc.forEach((a, i) => { if (a[2]) cs[i] = [a[0] / a[2], a[1] / a[2]]; });
      }
      cs.forEach(p => hits.push({ x: p[0], y: p[1], merged: k }));
    }
    const rc = cand.filter(c => Math.sqrt(c.l1 / c.l2) < 1.5).map(c => c.coreN).sort((a, b) => a - b);
    const coreMm2 = rc.length ? rc[Math.floor(rc.length / 2)] / mm2 : 0;
    if (opts.debugComps) opts.debugComps.push(...comps.map(c => ({ x: c.x, y: c.y, area: c.n / mm2, core: c.coreN / mm2, deep: c.deep / mm2, elong: Math.sqrt(c.l1 / c.l2), bw: c.bw, bh: c.bh, cand: cand.includes(c), print: inPrint((c.x - disc.cx) / px, (c.y - disc.cy) / px, true) })));
    return { hits, single: single / mm2, coreMm2, nRound: rc.length, comps: cand.length };
  }


  // ---------- 2b. Lokal ringkontroll ----------
  // Bilden är sällan helt rak framifrån, och tavlans mitt kan sitta lite snett. Mät därför den närmaste
  // tryckta ringlinjen bredvid varje hål och räkna avståndet till den i stället för till den idealiska cirkeln.
  function bilinear(g, w, h, x, y) {
    const x0 = Math.floor(x), y0 = Math.floor(y);
    if (x0 < 0 || y0 < 0 || x0 >= w - 1 || y0 >= h - 1) return -1;
    const fx = x - x0, fy = y - y0, i = y0 * w + x0;
    return g[i] * (1 - fx) * (1 - fy) + g[i + 1] * fx * (1 - fy) + g[i + w] * (1 - fx) * fy + g[i + w + 1] * fx * fy;
  }
  function localAdjust(G, disc, navy, hx, hy, caliber) {
    const { g, w, h } = G;
    const px = disc.r / BLACK_RADIUS_MM;
    const dx = hx - disc.cx, dy = hy - disc.cy, dpx = Math.hypot(dx, dy);
    if (dpx < 1) return 0;
    const dmm = dpx / px, e = dmm - caliber / 2;
    // Närmaste ringgräns
    const radii = [12.5]; for (let r = 25; r <= 250; r += 25) radii.push(r);
    let R = radii[0]; for (const r of radii) if (Math.abs(e - r) < Math.abs(e - R)) R = r;
    if (Math.abs(e - R) > 6) return 0;
    const ux = dx / dpx, uy = dy / dpx, nx = -uy, ny = ux;
    const contrast = (disc.paper - navy);
    const pts = [];
    // Mät linjen på båda sidor om hålet, en bit utanför hålets kant
    for (const side of [-1, 1]) for (const off of [caliber / 2 + 3, caliber / 2 + 4.5, caliber / 2 + 6, caliber / 2 + 8]) {
      const ox = hx + nx * side * off * px - ux * (dmm - R) * px, oy = hy + ny * side * off * px - uy * (dmm - R) * px;
      // ox,oy ligger nu ungefär på den förväntade linjen; sök längs den radiella riktningen
      let best = -Infinity, bt = 0;
      const win = 3, k = 0.8 * px, step = 0.25;
      for (let t = -win * px; t <= win * px; t += step) {
        const x = ox + ux * t, y = oy + uy * t;
        const v = bilinear(g, w, h, x, y), a = bilinear(g, w, h, x - ux * k, y - uy * k), b = bilinear(g, w, h, x + ux * k, y + uy * k);
        if (v < 0 || a < 0 || b < 0) { best = -Infinity; break; }
        let sc;
        if (R < 100) sc = v - (a + b) / 2;          // vit linje på svart
        else if (R === 100) sc = b - a;              // kanten svart -> ljust
        else sc = (a + b) / 2 - v;                   // mörk linje på ljust papper
        if (sc > best) { best = sc; bt = t; }
      }
      const need = R === 100 ? contrast * 0.4 : contrast * 0.12;
      if (best < need) continue;
      const lx = ox + ux * bt, ly = oy + uy * bt;
      pts.push(Math.hypot(lx - disc.cx, ly - disc.cy));
    }
    if (pts.length < 4) return 0;
    pts.sort((a, b) => a - b);
    let med = pts.length % 2 ? pts[(pts.length - 1) / 2] : (pts[pts.length / 2 - 1] + pts[pts.length / 2]) / 2;
    // Kräv att mätningarna stämmer överens (en sliten pappersflik kan se ut som en linje)
    const good = pts.filter(p => Math.abs(p - med) < 0.5 * px);
    if (good.length < 4) return 0;
    med = good.reduce((a, b) => a + b, 0) / good.length;
    // Mätpunkterna ligger lite vid sidan av hålets radie: korrigera för det (de ligger på samma cirkel)
    const adj = R - med / px; // hur mycket modellens avstånd ska flyttas
    if (Math.abs(adj) > 4) return 0;
    return Math.round(adj * 100) / 100;
  }

  // ---------- 3. Poäng ----------
  function scoreHit(hit, disc, caliber) {
    const pxPerMm = disc.r / BLACK_RADIUS_MM;
    const d = Math.hypot(hit.x - disc.cx, hit.y - disc.cy) / pxPerMm + (hit.adj || 0); // mm från mitten, justerat mot den uppmätta ringlinjen
    // Närmaste kant på kulhålet. Ringgränsen ligger i linjens ytterkant (linjen räknas till den högre ringen), ca 0,25 mm utanför dess mitt.
    const e = d - caliber / 2 - 0.25;
    let k = Math.ceil(e / RING_STEP_MM); if (k < 1) k = 1;
    let score = 11 - k; if (score < 0) score = 0;
    const x = score === 10 && e <= X_RADIUS_MM;
    // Osäker om hålkanten ligger nära en ringlinje
    let nearest = Infinity;
    for (let r = X_RADIUS_MM; r <= 250; r += (r === X_RADIUS_MM ? 12.5 : 25)) nearest = Math.min(nearest, Math.abs(e - r));
    return { score, isX: x, distMm: d, unsure: !!hit.merged };
  }

  // C30: cirkel med diameter 300 mm, avskuren nedtill (höjd 270 mm), centrerad på tavlans mitt
  const C30_R = 150, C30_FLAT = 120;
  function c30Hit(hit, disc, caliber) {
    const px = disc.r / BLACK_RADIUS_MM;
    const dx = (hit.x - disc.cx) / px, dy = (hit.y - disc.cy) / px;
    const rb = caliber / 2, d = Math.hypot(dx, dy);
    const inside = d - rb <= C30_R && dy - rb <= C30_FLAT;
    const margin = Math.min(Math.abs(d - rb - C30_R), dy > 0 ? Math.abs(dy - rb - C30_FLAT) : Infinity);
    return { hit: inside, distMm: d, unsure: !!hit.merged };
  }

  function analyze(img, opts) {
    opts = Object.assign({ caliber: 9.0, maxDim: 2000, coreRatio: 0.45 }, opts || {});
    // Analysera alltid i samma skala (pixlar per mm), oavsett om bilden visar hela tavlan eller bara den svarta ytan.
    // Skalan räknas från den svarta ytans kända storlek (200 mm), inte från bildens storlek.
    if (opts.targetPxPerMm) {
      const q = quickDisc(img, 400);
      if (q && q.r > 0) {
        const side = Math.max(img.width, img.height);
        opts.maxDim = Math.max(800, Math.min(side, Math.round(side * opts.targetPxPerMm / (q.r / 100))));
      }
    }
    const G = toGray(img, opts.maxDim);
    const disc0 = findBlackDisc(G);
    if (!disc0) return { ok: false, reason: 'Hittade inte tavlans svarta yta.' };
    const navy = discNavy(G, disc0);
    const ref = refineWithRings(G, disc0, navy);
    const disc = Object.assign({}, disc0, { cx: ref.cx, cy: ref.cy, r: ref.r });
    const H = findHoles(G, disc, navy, opts);
    if (opts.debugComps) opts.debugComps.forEach(c => { c.x /= G.scale; c.y /= G.scale; });
    const inv = 1 / G.scale;
    const hd = H.nRound ? 2 * Math.sqrt(H.coreMm2 / Math.PI) : 0;
    const adjCal = opts.scoreCaliber || (hd > 0 ? (hd < 5 ? 5.6 : 9.0) : opts.caliber);
    return {
      ok: true,
      disc: { cx: disc.cx * inv, cy: disc.cy * inv, r: disc.r * inv },
      hits: H.hits.map(hh => ({ x: hh.x * inv, y: hh.y * inv, merged: hh.merged, adj: localAdjust(G, disc, navy, hh.x, hh.y, adjCal) })),
      holeDiamMm: H.nRound ? 2 * Math.sqrt(H.coreMm2 / Math.PI) : 0, nRound: H.nRound, debug: { navy, rings: ref.rings, single: H.single, disc0: { cx: disc0.cx * inv, cy: disc0.cy * inv, r: disc0.r * inv } }
    };
  }

  // Snabb kontroll för videoflödet: hitta bara den svarta ytan i en liten bild, och mät skärpan
  function quickDisc(img, maxDim) {
    const G = toGray(img, maxDim || 360);
    const d = findBlackDisc(G);
    if (!d) return null;
    const { g, w, h } = G;
    // Skärpa: variansen av Laplace-filtret inom den svarta ytan
    let sum = 0, sum2 = 0, n = 0;
    const r = d.r * 0.9;
    for (let y = Math.max(1, Math.floor(d.cy - r)); y < Math.min(h - 1, d.cy + r); y++)
      for (let x = Math.max(1, Math.floor(d.cx - r)); x < Math.min(w - 1, d.cx + r); x++) {
        const i = y * w + x;
        const lap = 4 * g[i] - g[i - 1] - g[i + 1] - g[i - w] - g[i + w];
        sum += lap; sum2 += lap * lap; n++;
      }
    const sharp = n ? sum2 / n - (sum / n) * (sum / n) : 0;
    const inv = 1 / G.scale;
    return { cx: d.cx * inv, cy: d.cy * inv, r: d.r * inv, support: d.support, sharp, w: img.width, h: img.height };
  }
  function sharpness(img, maxDim) {
    const G = toGray(img, maxDim || 600), { g, w, h } = G;
    let sum = 0, sum2 = 0, n = 0;
    for (let y = 1; y < h - 1; y += 1) for (let x = 1; x < w - 1; x += 1) { const i = y * w + x; const l = 4 * g[i] - g[i - 1] - g[i + 1] - g[i - w] - g[i + w]; sum += l; sum2 += l * l; n++; }
    return sum2 / n - (sum / n) * (sum / n);
  }

  root.TargetScorer = { quickDisc, sharpness, analyze, scoreHit, c30Hit, C30_R, C30_FLAT, RING_STEP_MM, BLACK_RADIUS_MM, X_RADIUS_MM };
  if (typeof module !== 'undefined') module.exports = root.TargetScorer;
})(typeof window !== 'undefined' ? window : globalThis);

