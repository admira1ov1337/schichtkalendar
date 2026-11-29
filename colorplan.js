(function (root) {
  'use strict';

  // Vorlage: Jahresplan mit 3 x 4 Monatsblöcken (je 7 Spalten Mo–So, 6 Wochenzeilen),
  // Maße im entzerrten Bild (W x H). Die Blöcke werden einzeln nachjustiert.
  const TPL = {
    W: 1600, H: 1150,
    bands: [[50, 295], [298, 543], [546, 795], [798, 1048]],
    rowTop: 58, cw: 77, ch: 31
  };
  // Reihenfolge der Farbklassen
  const CLS = { GREEN: 0, WHITE: 1, TEAL: 2, RED: 3, LAV: 4, YELLOW: 5 };
  const COLOR_NAMES = ['Grün', 'Weiß', 'Türkis', 'Rot', 'Grau-Violett', 'Gelb'];

  // ---------- Grundfunktionen ----------
  function toGray(img) {
    const d = img.data, n = img.width * img.height, g = new Float32Array(n);
    for (let i = 0, p = 0; i < n; i++, p += 4) g[i] = 0.299 * d[p] + 0.587 * d[p + 1] + 0.114 * d[p + 2];
    return g;
  }

  function boxBlur(src, w, h, r) {
    const tmp = new Float32Array(w * h), out = new Float32Array(w * h);
    const k = 2 * r + 1;
    for (let y = 0; y < h; y++) {
      const o = y * w;
      let s = 0;
      for (let x = -r; x <= r; x++) s += src[o + Math.min(w - 1, Math.max(0, x))];
      for (let x = 0; x < w; x++) {
        tmp[o + x] = s / k;
        s += src[o + Math.min(w - 1, x + r + 1)] - src[o + Math.max(0, x - r)];
      }
    }
    for (let x = 0; x < w; x++) {
      let s = 0;
      for (let y = -r; y <= r; y++) s += tmp[Math.min(h - 1, Math.max(0, y)) * w + x];
      for (let y = 0; y < h; y++) {
        out[y * w + x] = s / k;
        s += tmp[Math.min(h - 1, y + r + 1) * w + x] - tmp[Math.max(0, y - r) * w + x];
      }
    }
    return out;
  }

  function percentile(arr, p, step) {
    const s = [];
    for (let i = 0; i < arr.length; i += step) s.push(arr[i]);
    s.sort((a, b) => a - b);
    return s[Math.min(s.length - 1, Math.floor(s.length * p))];
  }

  function median(a) {
    const s = Array.from(a).sort((x, y) => x - y);
    return s.length ? s[s.length >> 1] : 0;
  }

  // ---------- Rahmen des Plans finden ----------
  function fitLine(pts) {
    let inl = pts, a = 0, b = 0;
    for (let it = 0; it < 5; it++) {
      const n = inl.length;
      let st = 0, sv = 0, stt = 0, stv = 0;
      for (const p of inl) { st += p[0]; sv += p[1]; stt += p[0] * p[0]; stv += p[0] * p[1]; }
      const den = n * stt - st * st;
      if (!n || Math.abs(den) < 1e-9) return null;
      a = (n * stv - st * sv) / den;
      b = (sv - a * st) / n;
      const res = pts.map((p) => Math.abs(p[1] - (a * p[0] + b)));
      const thr = Math.max(2.5, 2 * median(inl.map((p) => Math.abs(p[1] - (a * p[0] + b)))));
      const next = pts.filter((p, i) => res[i] <= thr);
      if (next.length < 5) break;
      inl = next;
    }
    return { a, b, n: inl.length };
  }

  function scanFrame(get, n, paperRun, tp, td) {
    let run = 0, seen = false;
    for (let i = 0; i < n; i++) {
      const v = get(i);
      if (!seen) {
        if (v > tp) { if (++run >= paperRun) seen = true; } else run = 0;
      } else if (v < td) return i;
    }
    return -1;
  }

  // Sucht von allen vier Seiten den ersten dunklen Strich hinter dem weißen Kartenrand
  function detectFrame(img) {
    const w = img.width, h = img.height;
    const g = boxBlur(toGray(img), w, h, 1);
    const P = percentile(g, 0.95, 5);
    const tp = P * 0.6, td = P * 0.34, run = Math.max(4, Math.round(Math.min(w, h) * 0.008));
    const N = 31;
    const L = [], R = [], T = [], B = [];
    for (let i = 0; i < N; i++) {
      const f = 0.2 + 0.6 * i / (N - 1);
      const y = Math.round(h * f), x = Math.round(w * f);
      let v = scanFrame((j) => g[y * w + j], w, run, tp, td); if (v >= 0) L.push([y, v]);
      v = scanFrame((j) => g[y * w + (w - 1 - j)], w, run, tp, td); if (v >= 0) R.push([y, w - 1 - v]);
      v = scanFrame((j) => g[j * w + x], h, run, tp, td); if (v >= 0) T.push([x, v]);
      v = scanFrame((j) => g[(h - 1 - j) * w + x], h, run, tp, td); if (v >= 0) B.push([x, h - 1 - v]);
    }
    if ([L, R, T, B].some((s) => s.length < 8)) return null;
    const lines = [fitLine(L), fitLine(R), fitLine(T), fitLine(B)];
    if (lines.some((l) => !l || l.n < 8)) return null;
    const [l, r, t, b] = lines;
    const cross = (v, hz) => { // v: x = a*y+b, hz: y = a*x+b
      const x = (v.a * hz.b + v.b) / (1 - v.a * hz.a);
      return [x, hz.a * x + hz.b];
    };
    const q = [cross(l, t), cross(r, t), cross(r, b), cross(l, b)];
    return validQuad(q, w, h) ? q : null;
  }

  function validQuad(q, w, h) {
    let area = 0, sign = 0;
    for (let i = 0; i < 4; i++) {
      const a = q[i], b = q[(i + 1) % 4], c = q[(i + 2) % 4];
      const cr = (b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]);
      if (cr === 0 || (sign && Math.sign(cr) !== sign)) return false;
      sign = Math.sign(cr);
      area += a[0] * b[1] - b[0] * a[1];
    }
    return Math.abs(area) / 2 > w * h * 0.2;
  }

  // ---------- Entzerren ----------
  function solve(A, b) {
    const n = b.length;
    for (let i = 0; i < n; i++) {
      let p = i;
      for (let r = i + 1; r < n; r++) if (Math.abs(A[r][i]) > Math.abs(A[p][i])) p = r;
      [A[i], A[p]] = [A[p], A[i]]; [b[i], b[p]] = [b[p], b[i]];
      for (let r = i + 1; r < n; r++) {
        const f = A[r][i] / A[i][i];
        for (let c = i; c < n; c++) A[r][c] -= f * A[i][c];
        b[r] -= f * b[i];
      }
    }
    const x = new Array(n);
    for (let i = n - 1; i >= 0; i--) {
      let s = b[i];
      for (let c = i + 1; c < n; c++) s -= A[i][c] * x[c];
      x[i] = s / A[i][i];
    }
    return x;
  }

  // Homographie: Zielrechteck (0,0)-(W,H) -> Quelle q
  function homography(q, W, H) {
    const dst = [[0, 0], [W, 0], [W, H], [0, H]];
    const A = [], b = [];
    for (let i = 0; i < 4; i++) {
      const [x, y] = dst[i], [u, v] = q[i];
      A.push([x, y, 1, 0, 0, 0, -u * x, -u * y]); b.push(u);
      A.push([0, 0, 0, x, y, 1, -v * x, -v * y]); b.push(v);
    }
    return solve(A, b);
  }

  function warp(img, q, W, H) {
    const m = homography(q, W, H);
    const out = new Uint8ClampedArray(W * H * 4);
    const sw = img.width, sh = img.height, sd = img.data;
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const d = m[6] * x + m[7] * y + 1;
        let u = (m[0] * x + m[1] * y + m[2]) / d, v = (m[3] * x + m[4] * y + m[5]) / d;
        u = Math.min(sw - 1.001, Math.max(0, u)); v = Math.min(sh - 1.001, Math.max(0, v));
        const x0 = u | 0, y0 = v | 0, fx = u - x0, fy = v - y0;
        const i00 = (y0 * sw + x0) * 4, i10 = i00 + 4, i01 = i00 + sw * 4, i11 = i01 + 4;
        const o = (y * W + x) * 4;
        for (let c = 0; c < 3; c++) {
          out[o + c] = (sd[i00 + c] * (1 - fx) + sd[i10 + c] * fx) * (1 - fy) + (sd[i01 + c] * (1 - fx) + sd[i11 + c] * fx) * fy;
        }
        out[o + 3] = 255;
      }
    }
    return { data: out, width: W, height: H };
  }

  // ---------- Monatsblöcke einpassen ----------
  function makeScorer(ridge, W, H) {
    const YS = [], XS = [];
    for (let i = 0; i < 24; i++) YS.push(0.2 + 5.6 * i / 23);
    for (let i = 0; i < 30; i++) XS.push(0.2 + 6.6 * i / 29);
    return function (x0, y0, cw, ch) {
      let s = 0;
      for (let i = 0; i < 8; i++) {
        const x = Math.round(x0 + i * cw);
        if (x < 0 || x >= W) { s -= 100; continue; }
        for (let k = 0; k < YS.length; k++) {
          const y = Math.min(H - 1, Math.max(0, Math.round(y0 + ch * YS[k])));
          s += ridge[y * W + x];
        }
      }
      for (let j = 0; j < 7; j++) {
        const y = Math.round(y0 + j * ch);
        if (y < 0 || y >= H) continue;
        for (let k = 0; k < XS.length; k++) {
          const x = Math.min(W - 1, Math.max(0, Math.round(x0 + cw * XS[k])));
          s += ridge[y * W + x];
        }
      }
      return s / (8 * YS.length + 7 * XS.length);
    };
  }

  function climb(score, b) {
    for (const step of [1, 0.5]) {
      let imp = true;
      while (imp) {
        imp = false;
        const moves = [[step, 0, 0, 0], [-step, 0, 0, 0], [0, step, 0, 0], [0, -step, 0, 0],
          [0, 0, step * 0.5, 0], [0, 0, -step * 0.5, 0], [0, 0, 0, step * 0.3], [0, 0, 0, -step * 0.3]];
        for (const m of moves) {
          const s = score(b.x + m[0], b.y + m[1], b.cw + m[2], b.ch + m[3]);
          if (s > b.s + 1e-6) { b = { s, x: b.x + m[0], y: b.y + m[1], cw: b.cw + m[2], ch: b.ch + m[3] }; imp = true; }
        }
      }
    }
    return b;
  }

  // Grobe Suche über Lage (Schrittweite step), dann Feinanpassung der besten Kandidaten.
  // Ein kleiner Abstandsstrafwert verhindert, dass die periodische Gitterstruktur um eine Zeile/Spalte verrutscht.
  function search(score0, xc, yc, cwc, chc, dxr, dyr, step) {
    // Die Suche bleibt im Fenster: sonst springt das periodische Gitter um eine Zeile/Spalte
    const score = (x, y, cw, ch) => (Math.abs(x - xc) > dxr + 1 || Math.abs(y - yc) > dyr + 1
      ? -1e9
      : score0(x, y, cw, ch) - 0.05 * Math.abs(x - xc) - 0.12 * Math.abs(y - yc));
    const cands = [];
    for (let dy = -dyr; dy <= dyr; dy += step) {
      for (let dx = -dxr; dx <= dxr; dx += step) {
        for (const sc of [0.98, 1, 1.02]) {
          for (const sch of [0.97, 1, 1.03]) cands.push({ s: score(xc + dx, yc + dy, cwc * sc, chc * sch), x: xc + dx, y: yc + dy, cw: cwc * sc, ch: chc * sch });
        }
      }
    }
    cands.sort((a, b) => b.s - a.s);
    const picks = [];
    for (const c of cands) {
      if (picks.every((p) => Math.abs(p.x - c.x) > step * 2 || Math.abs(p.y - c.y) > step * 2)) picks.push(c);
      if (picks.length >= 4) break;
    }
    let best = null;
    for (const c of picks) {
      let b = climb(score, { s: c.s, x: c.x, y: c.y, cw: c.cw, ch: c.ch });
      if (!best || b.s > best.s) best = b;
    }
    return best;
  }

  // Robuste Gerade v = a + b*idx durch die meisten Punkte (RANSAC über Punktpaare)
  function robustLine(pts, thr, maxSlope) {
    let best = null;
    for (let i = 0; i < pts.length; i++) {
      for (let j = i + 1; j < pts.length; j++) {
        if (pts[i].idx === pts[j].idx) continue;
        const b = (pts[j].v - pts[i].v) / (pts[j].idx - pts[i].idx);
        if (Math.abs(b) > maxSlope) continue;
        const a = pts[i].v - b * pts[i].idx;
        const inl = pts.filter((p) => Math.abs(p.v - (a + b * p.idx)) <= thr);
        const sc = inl.length - 0.01 * Math.abs(b);
        if (!best || sc > best.sc) best = { sc, inl };
      }
    }
    if (!best) { const m = median(pts.map((p) => p.v)); return () => m; }
    const n = best.inl.length, mi = best.inl.reduce((s, p) => s + p.idx, 0) / n, mv = best.inl.reduce((s, p) => s + p.v, 0) / n;
    let sxx = 0, sxy = 0;
    best.inl.forEach((p) => { sxx += (p.idx - mi) ** 2; sxy += (p.idx - mi) * (p.v - mv); });
    const b = sxx > 0 ? sxy / sxx : 0, a = mv - b * mi;
    return (idx) => a + b * idx;
  }

  function fitBlocks(rect) {
    const { width: W, height: H } = rect;
    const gray = toGray(rect);
    const blur = boxBlur(gray, W, H, 4);
    const ridge = new Float32Array(W * H);
    for (let i = 0; i < ridge.length; i++) ridge[i] = Math.max(0, blur[i] - gray[i]);
    const score = makeScorer(ridge, W, H);
    const nomX = (c) => c * W / 3 + 3, nomY = (r) => TPL.bands[r][0] + TPL.rowTop;
    const first = [];
    for (let m = 0; m < 12; m++) {
      const r = (m / 3) | 0, c = m % 3;
      first.push(search(score, nomX(c), nomY(r), TPL.cw, TPL.ch, 40, 22, 3));
    }
    // Alle Blöcke sitzen auf einer gemeinsamen, leicht verkippten Gitterlage:
    // Ausreißer (z. B. um eine Zeile verrutscht) werden per RANSAC erkannt und ignoriert.
    const predY = robustLine(first.map((f, m) => ({ idx: (m / 3) | 0, v: f.y - nomY((m / 3) | 0) })), 7, 12);
    const predX = robustLine(first.map((f, m) => ({ idx: m % 3, v: f.x - nomX(m % 3) })), 10, 20);
    const mcw = [0, 1, 2].map((c) => median([0, 1, 2, 3].map((r) => first[r * 3 + c].cw)));
    const mch = median(first.map((f) => f.ch));
    const fits = [];
    let edge = 0;
    for (let m = 0; m < 12; m++) {
      const r = (m / 3) | 0, c = m % 3;
      const xc = nomX(c) + predX(c), yc = nomY(r) + predY(r);
      const f = search(score, xc, yc, mcw[c], mch, 12, 10, 2);
      if (Math.abs(f.x - xc) >= 11 || Math.abs(f.y - yc) >= 9) edge++;
      fits.push(f);
    }
    fits.edge = edge;
    return fits;
  }

  // ---------- Farbklassifikation ----------
  function rgbToHsv(r, g, b) {
    r /= 255; g /= 255; b /= 255;
    const mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn;
    let h = 0;
    if (d) {
      if (mx === r) h = ((g - b) / d + 6) % 6;
      else if (mx === g) h = (b - r) / d + 2;
      else h = (r - g) / d + 4;
      h *= 60;
    }
    return [h, mx ? d / mx : 0, mx];
  }

  function rgbToLab(r, g, b) {
    const f = (c) => { c /= 255; return c > 0.04045 ? Math.pow((c + 0.055) / 1.055, 2.4) : c / 12.92; };
    const R = f(r), G = f(g), B = f(b);
    const X = (0.4124 * R + 0.3576 * G + 0.1805 * B) / 0.95047, Y = 0.2126 * R + 0.7152 * G + 0.0722 * B, Z = (0.0193 * R + 0.1192 * G + 0.9505 * B) / 1.08883;
    const t = (v) => (v > 0.008856 ? Math.cbrt(v) : 7.787 * v + 16 / 116);
    const fx = t(X), fy = t(Y), fz = t(Z);
    return [116 * fy - 16, 500 * (fx - fy), 200 * (fy - fz)];
  }

  function sampleRGB(rect, cx, cy, cw, ch) {
    const W = rect.width, H = rect.height, d = rect.data;
    const x0 = Math.max(0, Math.round(cx - cw * 0.2)), x1 = Math.min(W - 1, Math.round(cx + cw * 0.2));
    const y0 = Math.max(0, Math.round(cy - ch * 0.2)), y1 = Math.min(H - 1, Math.round(cy + ch * 0.2));
    const R = [], G = [], B = [];
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) { const i = (y * W + x) * 4; R.push(d[i]); G.push(d[i + 1]); B.push(d[i + 2]); }
    return R.length ? [median(R), median(G), median(B)] : [255, 255, 255];
  }

  // Eindeutig farbige Zellen; -1 = (fast) farblos (weiß oder grau-violett)
  function colorClass(rgb) {
    const [h, s] = rgbToHsv(rgb[0], rgb[1], rgb[2]);
    if (s < 0.25) return -1;
    if (h < 16 || h >= 330) return CLS.RED;
    if (h < 76) return CLS.YELLOW;
    if (h < 150) return CLS.GREEN;
    if (h < 205) return CLS.TEAL;
    return CLS.LAV;
  }

  function monthLayout(year, m) {
    return { off: (new Date(year, m, 1).getDay() + 6) % 7, dim: new Date(year, m + 1, 0).getDate() };
  }

  function sampleAll(rect, fits) {
    const months = [];
    for (let m = 0; m < 12; m++) {
      const f = fits[m], cells = [];
      for (let idx = 0; idx < 42; idx++) {
        const row = (idx / 7) | 0, col = idx % 7;
        const cx = f.x + (col + 0.5) * f.cw, cy = f.y + (row + 0.5) * f.ch;
        const inside = cy + f.ch * 0.3 < rect.height && cx + f.cw * 0.3 < rect.width;
        const rgb = inside ? sampleRGB(rect, cx, cy, f.cw, f.ch) : null;
        cells.push({ cx, cy, rgb, cc: rgb ? colorClass(rgb) : -1 });
      }
      months.push(cells);
    }
    return months;
  }

  // Im richtigen Jahr liegen in den leeren Feldern vor dem 1. und nach dem letzten Tag keine Farben
  function yearViolations(months, year) {
    let viol = 0, pad = 0;
    for (let m = 0; m < 12; m++) {
      const { off, dim } = monthLayout(year, m);
      for (let idx = 0; idx < 42; idx++) {
        if (idx >= off && idx < off + dim) continue;
        const c = months[m][idx];
        if (!c.rgb) continue;
        pad++;
        if (c.cc >= 0) viol++;
      }
    }
    return { viol, pad };
  }

  function pickYear(months, hint) {
    let best = [];
    let min = Infinity;
    const res = [];
    for (let y = 1990; y <= 2100; y++) {
      const v = yearViolations(months, y);
      res.push({ year: y, viol: v.viol, pad: v.pad });
      if (v.viol < min) min = v.viol;
    }
    best = res.filter((r) => r.viol <= min + 1);
    best.sort((a, b) => Math.abs(a.year - hint) - Math.abs(b.year - hint));
    const pick = best[0];
    return { year: pick.year, viol: pick.viol, pad: pick.pad, rate: pick.pad ? pick.viol / pick.pad : 1 };
  }

  function classifyYear(months, year) {
    const cells = [];
    const counts = [0, 0, 0, 0, 0, 0];
    // Globale Weißreferenz als Rückfall
    const allPad = [];
    for (let m = 0; m < 12; m++) {
      const { off, dim } = monthLayout(year, m);
      months[m].forEach((c, idx) => { if ((idx < off || idx >= off + dim) && c.rgb && c.cc < 0) allPad.push(rgbToLab(...c.rgb)); });
    }
    const globalRef = allPad.length ? [0, 1, 2].map((k) => median(allPad.map((l) => l[k]))) : [200, 128, 128];
    for (let m = 0; m < 12; m++) {
      const { off, dim } = monthLayout(year, m);
      const pads = [];
      months[m].forEach((c, idx) => { if ((idx < off || idx >= off + dim) && c.rgb && c.cc < 0) pads.push(rgbToLab(...c.rgb)); });
      const ref = pads.length >= 3 ? [0, 1, 2].map((k) => median(pads.map((l) => l[k]))) : globalRef;
      for (let d = 1; d <= dim; d++) {
        const c = months[m][off + d - 1];
        let cls = -1;
        if (c.rgb) {
          if (c.cc >= 0) cls = c.cc;
          else {
            const lab = rgbToLab(...c.rgb);
            const tint = (lab[1] - ref[1]) - (lab[2] - ref[2]);
            // Grau-Violett = deutlich dunkler als das Weiß des Monats und bläulich-violett getönt
            cls = tint >= 6 && lab[0] < ref[0] * 0.72 ? CLS.LAV : CLS.WHITE;
          }
        }
        const date = year + '-' + String(m + 1).padStart(2, '0') + '-' + String(d).padStart(2, '0');
        cells.push({ date, cls, x: c.cx, y: c.cy });
        if (cls >= 0) counts[cls]++;
      }
    }
    return { cells, counts };
  }

  function rotateQuad(q, k) {
    return [0, 1, 2, 3].map((i) => q[(i + k) % 4]);
  }

  // Ein Farbplan braucht echte Farben und mindestens drei verschiedene Farbklassen
  function plausible(counts, fits) {
    const total = counts.reduce((a, b) => a + b, 0) || 1;
    const colored = total - counts[CLS.WHITE];
    const kinds = counts.filter((n) => n >= 3).length;
    const avg = fits.reduce((a, f) => a + f.s, 0) / fits.length;
    return colored / total >= 0.25 && kinds >= 3 && avg >= 12;
  }

  // ---------- Hauptfunktion ----------
  // opts: { quad, rot (0-3), yearHint }
  function analyze(img, opts) {
    opts = opts || {};
    const quad = opts.quad || detectFrame(img);
    if (!quad) return null;
    const hint = opts.yearHint || new Date().getFullYear();
    const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
    // Der Plan ist querformatig: nur die zwei passenden Drehungen prüfen
    const wide = dist(quad[0], quad[1]) + dist(quad[3], quad[2]) >= dist(quad[0], quad[3]) + dist(quad[1], quad[2]);
    const rots = opts.rot != null ? [opts.rot] : wide ? [0, 2] : [1, 3];
    let best = null;
    for (const k of rots) {
      const q = rotateQuad(quad, k);
      const rect = warp(img, q, TPL.W, TPL.H);
      const fits = fitBlocks(rect);
      const months = sampleAll(rect, fits);
      const y = pickYear(months, hint);
      if (!best || y.rate < best.rate) best = { rot: k, quad, q, rect, fits, months, year: y.year, rate: y.rate, viol: y.viol };
    }
    const cl = classifyYear(best.months, best.year);
    return Object.assign(best, cl, { ok: best.rate < 0.02 && best.fits.edge <= 2 && plausible(cl.counts, best.fits) });
  }

  function reclassify(res, year) {
    const v = yearViolations(res.months, year);
    const cl = classifyYear(res.months, year);
    return Object.assign({}, res, cl, { year, viol: v.viol, rate: v.pad ? v.viol / v.pad : 1, ok: v.pad ? v.viol / v.pad < 0.02 && res.fits.edge <= 2 && plausible(cl.counts, res.fits) : false });
  }

  const api = { TPL, CLS, COLOR_NAMES, analyze, reclassify, detectFrame, warp, fitBlocks, rotateQuad };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.ColorPlan = api;
})(typeof self !== 'undefined' ? self : this);
