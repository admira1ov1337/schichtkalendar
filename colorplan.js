(function (root) {
  'use strict';

  // Vorlage: Jahresplan mit 3 x 4 Monatsblöcken (je 7 Spalten Mo–So, 6 Wochenzeilen),
  // Maße im entzerrten Bild (W x H). Die Blöcke werden einzeln nachjustiert.
  const TPL = {
    W: 1600, H: 1150,
    bands: [[50, 295], [298, 543], [546, 795], [798, 1048]],
    rowTop: 58, cw: 77, ch: 31,
    // Soll-Lage der 12 Monatsraster im entzerrten Bild: [x, y, Spaltenbreite, Zeilenhöhe]
    blocks: [[0.9, 116.5, 76, 30.8], [533.6, 112, 77.5, 31.2], [1076.2, 113.5, 75.5, 31.4],
      [0.9, 364.2, 76, 31.2], [532.6, 363.2, 78, 31.2], [1077.7, 365.2, 75.7, 31.2],
      [1.4, 614.4, 76, 31.3], [534.6, 615.9, 77.8, 31.2], [1079.7, 615.9, 75.5, 31.2],
      [0.9, 866.1, 76, 31.2], [533.6, 867.6, 78, 31.8], [1080.2, 868.1, 75.5, 31.2]]
  };
  const CLS = { GREEN: 0, WHITE: 1, TEAL: 2, RED: 3, LAV: 4, YELLOW: 5 };
  const COLOR_NAMES = ['Grün', 'Weiß', 'Türkis', 'Rot', 'Grau-Violett', 'Gelb'];
  // Referenzfarben der sechs Standardfarben des Plans (Lab bzw. sRGB), bezogen auf Weiß = 255
  const DEF_LAB = [[49, -38, 26], [100, 0, 0], [57, -37, 3], [47, 52, 30], [67, 4, -9], [87, -5, 85]];
  const DEF_RGB = [[44, 128, 56], [255, 255, 255], [38, 156, 137], [200, 56, 58], [160, 158, 190], [242, 214, 10]];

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
    if (!best) { const m = median(pts.map((p) => p.v)); return Object.assign(() => m, { a: m, b: 0, n: 0 }); }
    const n = best.inl.length, mi = best.inl.reduce((s, p) => s + p.idx, 0) / n, mv = best.inl.reduce((s, p) => s + p.v, 0) / n;
    let sxx = 0, sxy = 0;
    best.inl.forEach((p) => { sxx += (p.idx - mi) ** 2; sxy += (p.idx - mi) * (p.v - mv); });
    const b = sxx > 0 ? sxy / sxx : 0, a = mv - b * mi;
    return Object.assign((idx) => a + b * idx, { a, b, n });
  }

  // ---------- Rahmen des Plans finden ----------
  // Läuft von allen vier Seiten ins Bild: weißer Kartenrand, dann der schwarze Rahmen des Plans.
  function scanFrame(get, n, run, tp) {
    let cnt = 0, seen = false, sum = 0, td = 0;
    for (let i = 0; i < n; i++) {
      const v = get(i);
      if (!seen) {
        if (v > tp) { cnt++; sum += v; if (cnt >= run) { seen = true; td = (sum / cnt) * 0.72; } } else { cnt = 0; sum = 0; }
      } else if (v < td) {
        // Mitte der dunklen Linie: Minimum in der unmittelbaren Fortsetzung
        let bi = i, bv = v;
        for (let j = i + 1; j < Math.min(n, i + run * 2); j++) { const w = get(j); if (w < bv) { bv = w; bi = j; } }
        return bi;
      }
    }
    return -1;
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
    return Math.abs(area) / 2 > w * h * 0.15;
  }

  function detectFrame(img) {
    const w = img.width, h = img.height;
    const g = boxBlur(toGray(img), w, h, 1);
    const P = percentile(g, 0.92, 5);
    const tp = P * 0.55, run = Math.max(4, Math.round(Math.min(w, h) * 0.008));
    const N = 41;
    const L = [], R = [], T = [], B = [];
    for (let i = 0; i < N; i++) {
      const f = 0.15 + 0.7 * i / (N - 1);
      const y = Math.round(h * f), x = Math.round(w * f);
      let v = scanFrame((j) => g[y * w + j], w, run, tp); if (v >= 0) L.push({ idx: y, v });
      v = scanFrame((j) => g[y * w + (w - 1 - j)], w, run, tp); if (v >= 0) R.push({ idx: y, v: w - 1 - v });
      v = scanFrame((j) => g[j * w + x], h, run, tp); if (v >= 0) T.push({ idx: x, v });
      v = scanFrame((j) => g[(h - 1 - j) * w + x], h, run, tp); if (v >= 0) B.push({ idx: x, v: h - 1 - v });
    }
    if ([L, R, T, B].some((s) => s.length < 10)) return null;
    const thr = Math.max(3, Math.max(w, h) * 0.004);
    const lines = [L, R, T, B].map((s) => robustLine(s, thr, 0.5));
    if (lines.some((l) => l.n < 12)) return null;
    const [l, r, t, b] = lines;
    // l, r: x = a + b*y ; t, b: y = a + b*x
    const cross = (v, hz) => {
      const x = (v.a + v.b * hz.a) / (1 - v.b * hz.b);
      return [x, hz.a + hz.b * x];
    };
    const q = [cross(l, t), cross(r, t), cross(r, b), cross(l, b)];
    return validQuad(q, w, h) ? q : null;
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

  // Grobe Suche über Lage, dann Feinanpassung. Die Suche bleibt im Fenster, damit das
  // periodische Gitter nicht um eine Zeile/Spalte verrutscht.
  function search(score0, xc, yc, cwc, chc, dxr, dyr, step) {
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
      const b = climb(score, { s: c.s, x: c.x, y: c.y, cw: c.cw, ch: c.ch });
      if (!best || b.s > best.s) best = b;
    }
    // Rohwert ohne Strafterm für spätere Vergleiche
    best.s = score0(best.x, best.y, best.cw, best.ch);
    return best;
  }

  // narrow = true: Raster liegt schon fast richtig (nach der Ausrichtungs-Korrektur) – nur noch feinjustieren
  function fitBlocks(rect, narrow) {
    const { width: W, height: H } = rect;
    const gray = toGray(rect);
    const blur = boxBlur(gray, W, H, 4);
    const ridge = new Float32Array(W * H);
    for (let i = 0; i < ridge.length; i++) ridge[i] = Math.max(0, blur[i] - gray[i]);
    const score = makeScorer(ridge, W, H);
    const nom = TPL.blocks;
    const fits = [];
    let edge = 0;
    if (narrow === true) {
      nom.forEach((n) => {
        const f = search(score, n[0], n[1], n[2], n[3], 14, 10, 2);
        if (Math.abs(f.x - n[0]) >= 13 || Math.abs(f.y - n[1]) >= 9) edge++;
        fits.push(f);
      });
    } else {
      const first = nom.map((n) => search(score, n[0], n[1], n[2], n[3], 40, 22, 3));
      // Alle Blöcke sitzen auf einer gemeinsamen, leicht verkippten Gitterlage:
      // Ausreißer werden per RANSAC erkannt und ignoriert.
      const predY = robustLine(first.map((f, m) => ({ idx: (m / 3) | 0, v: f.y - nom[m][1] })), 7, 12);
      const predX = robustLine(first.map((f, m) => ({ idx: m % 3, v: f.x - nom[m][0] })), 10, 20);
      const mdw = [0, 1, 2].map((c) => median([0, 1, 2, 3].map((r) => first[r * 3 + c].cw / nom[r * 3 + c][2])));
      const mdh = median(first.map((f, m) => f.ch / nom[m][3]));
      nom.forEach((n, m) => {
        const r = (m / 3) | 0, c = m % 3;
        const xc = n[0] + predX(c), yc = n[1] + predY(r);
        const f = search(score, xc, yc, n[2] * mdw[c], n[3] * mdh, 12, 10, 2);
        if (Math.abs(f.x - xc) >= 11 || Math.abs(f.y - yc) >= 9) edge++;
        fits.push(f);
      });
    }
    fits.edge = edge;
    fits.score = score;
    return fits;
  }

  // ---------- Ausrichtung nachbessern ----------
  const applyH = (h, x, y) => { const d = h[6] * x + h[7] * y + 1; return [(h[0] * x + h[1] * y + h[2]) / d, (h[3] * x + h[4] * y + h[5]) / d]; };

  // Homographie src -> dst aus beliebig vielen Punktpaaren (Methode der kleinsten Quadrate)
  function homographyPts(src, dst) {
    const s = 1 / 1000;
    const AtA = Array.from({ length: 8 }, () => new Array(8).fill(0)), Atb = new Array(8).fill(0);
    const add = (row, bv) => { for (let i = 0; i < 8; i++) { Atb[i] += row[i] * bv; for (let j = 0; j < 8; j++) AtA[i][j] += row[i] * row[j]; } };
    src.forEach((p, k) => {
      const x = p[0] * s, y = p[1] * s, u = dst[k][0] * s, v = dst[k][1] * s;
      add([x, y, 1, 0, 0, 0, -u * x, -u * y], u);
      add([0, 0, 0, x, y, 1, -v * x, -v * y], v);
    });
    const h = solve(AtA, Atb);
    return [h[0], h[1], h[2] / s, h[3], h[4], h[5] / s, h[6] * s, h[7] * s];
  }

  function invertH(h) {
    const [a, b, c, d, e, f, g, i] = [h[0], h[1], h[2], h[3], h[4], h[5], h[6], h[7]];
    const det = a * (e - f * i) - b * (d - f * g) + c * (d * i - e * g);
    const m = [
      (e - f * i), (c * i - b), (b * f - c * e),
      (f * g - d), (a - c * g), (c * d - a * f),
      (d * i - e * g), (b * g - a * i), (a * e - b * d)
    ].map((v) => v / det);
    return [m[0] / m[8], m[1] / m[8], m[2] / m[8], m[3] / m[8], m[4] / m[8], m[5] / m[8], m[6] / m[8], m[7] / m[8]];
  }

  // Aus der Lage der gefundenen Monatsraster die Ecken des Plans im Foto neu berechnen
  function refineQuad(q, fits) {
    let src = [], dst = [];
    fits.forEach((f, m) => {
      const n = TPL.blocks[m];
      for (const [u, v] of [[0, 0], [7, 0], [0, 6], [7, 6]]) {
        src.push([f.x + u * f.cw, f.y + v * f.ch]);
        dst.push([n[0] + u * n[2], n[1] + v * n[3]]);
      }
    });
    let G = homographyPts(src, dst);
    for (let it = 0; it < 2; it++) {
      const res = src.map((p, k) => { const a = applyH(G, p[0], p[1]); return Math.hypot(a[0] - dst[k][0], a[1] - dst[k][1]); });
      const thr = Math.max(5, 2.5 * median(res));
      const keep = res.map((r) => r <= thr);
      if (keep.filter(Boolean).length < 24) break;
      G = homographyPts(src.filter((_, k) => keep[k]), dst.filter((_, k) => keep[k]));
    }
    if (G.some((v) => !isFinite(v))) return null;
    const Gi = invertH(G);
    const Hq = homography(q, TPL.W, TPL.H);
    const out = [[0, 0], [TPL.W, 0], [TPL.W, TPL.H], [0, TPL.H]].map((c) => { const r = applyH(Gi, c[0], c[1]); return applyH(Hq, r[0], r[1]); });
    return out.every((p) => isFinite(p[0]) && isFinite(p[1])) ? out : null;
  }

  // ---------- Farben ----------
  function rgbToSat(r, g, b) {
    const mx = Math.max(r, g, b), mn = Math.min(r, g, b);
    return mx ? (mx - mn) / mx : 0;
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
    // Oberes Quantil statt Median: die dunklen Ziffern im Feld sollen die Farbe nicht verfälschen
    const q = (a) => { a.sort((x, y) => x - y); return a[Math.min(a.length - 1, Math.floor(a.length * 0.7))]; };
    return R.length ? [q(R), q(G), q(B)] : [255, 255, 255];
  }

  // Eindeutig farbige (gesättigte) Zelle – Weiß und Grau-Violett zählen nicht dazu.
  // Gemessen relativ zum Weiß des Fotos, damit ein Farbstich des Lichts nicht stört.
  const isColored = (rgb, white) => rgbToSat(rgb[0] / white[0] * 255, rgb[1] / white[1] * 255, rgb[2] / white[2] * 255) >= 0.25;

  function monthLayout(year, m) {
    return { off: (new Date(year, m, 1).getDay() + 6) % 7, dim: new Date(year, m + 1, 0).getDate() };
  }

  function sampleCells(rect, p) {
    const cells = [];
    for (let idx = 0; idx < 42; idx++) {
      const row = (idx / 7) | 0, col = idx % 7;
      const cx = p.x + (col + 0.5) * p.cw, cy = p.y + (row + 0.5) * p.ch;
      const inside = cy + p.ch * 0.3 < rect.height && cx + p.cw * 0.3 < rect.width && cx > 0 && cy > 0;
      cells.push({ cx, cy, rgb: inside ? sampleRGB(rect, cx, cy, p.cw, p.ch) : null, col: false });
    }
    return cells;
  }

  // Pro Monatsblock mehrere Lagen (um ganze Zeilen/Spalten verschoben) vorbereiten
  function blockCandidates(rect, fits) {
    const blocks = fits.map((f) => {
      const list = [];
      for (const j of [0, -1, 1]) {
        for (const i of [0, -1, 1]) {
          const p = { x: f.x + i * f.cw, y: f.y + j * f.ch, cw: f.cw, ch: f.ch };
          if (p.x < -f.cw * 0.5 || p.y < 0) continue;
          const s = fits.score(p.x, p.y, p.cw, p.ch);
          list.push({ p, i, j, pen: 2.5 * (Math.abs(i) + Math.abs(j)) + Math.max(0, f.s - s) * 0.4, cells: sampleCells(rect, p) });
        }
      }
      return list;
    });
    // Weiß des Fotos: helle Quantile über alle Felder (Papier und Spät-Felder überwiegen)
    const all = [];
    blocks.forEach((cands) => cands[0].cells.forEach((c) => { if (c.rgb) all.push(c.rgb); }));
    const white = [0, 1, 2].map((k) => {
      const s = all.map((c) => c[k]).sort((a, b) => a - b);
      return Math.max(60, s[Math.floor(s.length * 0.85)] || 230);
    });
    blocks.forEach((cands) => cands.forEach((cand) => cand.cells.forEach((c) => { if (c.rgb) c.col = isColored(c.rgb, white); })));
    blocks.white = white;
    return blocks;
  }

  // Im richtigen Jahr liegen in den leeren Feldern vor dem 1. und nach dem letzten Tag keine Farben
  function candViol(cand, year, m) {
    const { off, dim } = monthLayout(year, m);
    let viol = 0, pad = 0;
    for (let idx = 0; idx < 42; idx++) {
      if (idx >= off && idx < off + dim) continue;
      const c = cand.cells[idx];
      if (!c.rgb) continue;
      pad++;
      if (c.col) viol++;
    }
    return { viol, pad };
  }

  // Wählt je Block die beste Lage für ein gegebenes Jahr
  function selectPlacement(blocks, year) {
    const sel = [];
    let tot = 0, viol = 0, pad = 0;
    blocks.forEach((cands, m) => {
      let best = null;
      cands.forEach((c, ci) => {
        const v = candViol(c, year, m);
        const cost = v.viol + c.pen;
        if (!best || cost < best.cost) best = { ci, cost, viol: v.viol, pad: v.pad };
      });
      sel.push(best.ci);
      tot += best.cost; viol += best.viol; pad += best.pad;
    });
    return { sel, tot, viol, pad, rate: pad ? viol / pad : 1 };
  }

  function pickYear(blocks, hint) {
    const res = [];
    let min = Infinity;
    for (let y = 1990; y <= 2100; y++) {
      const s = selectPlacement(blocks, y);
      res.push(Object.assign({ year: y }, s));
      if (s.tot < min) min = s.tot;
    }
    const near = res.filter((r) => r.tot <= min + 1).sort((a, b) => Math.abs(a.year - hint) - Math.abs(b.year - hint));
    return near[0];
  }

  // ---------- Farbklassifikation (beleuchtungsunabhängig) ----------
  const labDist = (a, b) => Math.hypot((a[0] - b[0]) * 0.8, a[1] - b[1], a[2] - b[2]);

  function classifyYear(blocks, pick, year) {
    const padPts = [];
    const per = blocks.map((cands, m) => {
      const cand = cands[pick.sel[m]];
      const { off, dim } = monthLayout(year, m);
      cand.cells.forEach((c, idx) => { if ((idx < off || idx >= off + dim) && c.rgb && !c.col) padPts.push({ x: c.cx, y: c.cy, rgb: c.rgb }); });
      return { cand, off, dim };
    });
    const globalRef = padPts.length >= 3 ? [0, 1, 2].map((k) => Math.max(60, median(padPts.map((p) => p.rgb[k])))) : [230, 230, 230];

    const pts = [];
    per.forEach((b, m) => {
      for (let d = 1; d <= b.dim; d++) {
        const c = b.cand.cells[b.off + d - 1];
        const date = year + '-' + String(m + 1).padStart(2, '0') + '-' + String(d).padStart(2, '0');
        pts.push({ date, x: c.cx, y: c.cy, rgb: c.rgb, n: null, lab: null, cls: -1 });
      }
    });
    const valid = pts.filter((p) => p.rgb);

    // Weißreferenz an der jeweiligen Stelle: gewichtetes Mittel der nächsten leeren/weißen Felder.
    // Das gleicht Licht, Schatten und Farbstich lokal aus.
    const localRef = (x, y, refs, sigma) => {
      let sw = 0; const s = [0, 0, 0];
      for (const r of refs) {
        const d2 = (r.x - x) ** 2 + (r.y - y) ** 2;
        const w = Math.exp(-d2 / (2 * sigma * sigma));
        sw += w; s[0] += w * r.rgb[0]; s[1] += w * r.rgb[1]; s[2] += w * r.rgb[2];
      }
      return sw < 0.05 ? globalRef : s.map((v) => Math.max(60, v / sw));
    };
    const normalize = (refs, sigma) => valid.forEach((p) => {
      const ref = localRef(p.x, p.y, refs, sigma);
      p.n = [0, 1, 2].map((k) => Math.min(255, (p.rgb[k] / ref[k]) * 255));
      p.lab = rgbToLab(p.n[0], p.n[1], p.n[2]);
    });

    const assign = (C) => valid.forEach((p) => {
      let bi = 0, bd = Infinity;
      C.forEach((c, k) => { const d = labDist(p.lab, c); if (d < bd) { bd = d; bi = k; } });
      p.cls = bi; p.dist = bd;
    });
    // k-Means mit den Standardfarben als Startwerten
    const cluster = () => {
      let C = DEF_LAB.map((c) => c.slice());
      for (let it = 0; it < 8; it++) {
        assign(C);
        C = C.map((c, k) => {
          const m = valid.filter((p) => p.cls === k);
          if (m.length < 3) return DEF_LAB[k].slice();
          const nc = [0, 1, 2].map((i) => median(m.map((p) => p.lab[i])));
          return labDist(nc, DEF_LAB[k]) > 40 ? DEF_LAB[k].slice() : nc;
        });
      }
      assign(C);
    };

    normalize(padPts, 130);
    cluster();
    // zweiter Durchgang: sicher weiße Datumsfelder liefern zusätzliche Referenzpunkte
    const whites = valid.filter((p) => p.cls === CLS.WHITE && p.dist < 12).map((p) => ({ x: p.x, y: p.y, rgb: p.rgb }));
    normalize(padPts.concat(whites), 90);
    cluster();

    // Farben, die zu keiner Standardfarbe passen, werden als zusätzliche Klassen gesammelt
    const extra = [];
    valid.filter((p) => p.dist > 30).forEach((p) => {
      let hit = extra.find((e) => labDist(e.c, p.lab) < 22);
      if (!hit) { hit = { c: p.lab.slice(), m: [] }; extra.push(hit); }
      hit.m.push(p);
      hit.c = [0, 1, 2].map((i) => median(hit.m.map((q) => q.lab[i])));
    });
    const keep = extra.filter((e) => e.m.length >= 4).slice(0, 4);
    keep.forEach((e, i) => e.m.forEach((p) => { p.cls = 6 + i; }));

    const n = 6 + keep.length;
    const counts = new Array(n).fill(0);
    const rgbs = new Array(n).fill(null).map(() => []);
    valid.forEach((p) => { counts[p.cls]++; rgbs[p.cls].push(p.n); });
    const classRgb = rgbs.map((arr, k) => (arr.length >= 2 ? [0, 1, 2].map((i) => Math.round(median(arr.map((q) => q[i])))) : (DEF_RGB[k] || [128, 128, 128])));
    return { cells: pts.map((p) => ({ date: p.date, cls: p.rgb ? p.cls : -1, x: p.x, y: p.y, lab: p.lab })), counts, classRgb };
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
    return colored / total >= 0.25 && kinds >= 3 && avg >= 8;
  }

  function finish(res) {
    res.shifted = res.blocks.reduce((s, cands, m) => { const c = cands[res.pick.sel[m]]; return s + (c.i || c.j ? 1 : 0); }, 0);
    res.ok = res.rate < 0.02 && res.fits.edge <= 3 && res.shifted <= 3 && plausible(res.counts, res.fits);
    return res;
  }

  const meanScore = (fits) => fits.reduce((a, f) => a + f.s, 0) / fits.length;

  // Ausrichtung (0–3 mal 90°): Unten liegt die farbige Legende, oben nur Titel und Wochentage ohne Farbe
  function orientationScores(img, quad) {
    const w = 320, h = 230;
    return [0, 1, 2, 3].map((k) => {
      const r = warp(img, rotateQuad(quad, k), w, h);
      const white = [0, 1, 2].map((c) => {
        const s = []; for (let i = c; i < r.data.length; i += 16) s.push(r.data[i]);
        s.sort((a, b) => a - b); return Math.max(60, s[Math.floor(s.length * 0.9)]);
      });
      const frac = (y0, y1) => {
        let n = 0, t = 0;
        for (let y = Math.floor(h * y0); y < Math.floor(h * y1); y++) {
          for (let x = Math.floor(w * 0.05); x < Math.floor(w * 0.95); x++) {
            const i = (y * w + x) * 4; t++;
            if (rgbToSat(r.data[i] / white[0] * 255, r.data[i + 1] / white[1] * 255, r.data[i + 2] / white[2] * 255) > 0.3) n++;
          }
        }
        return n / Math.max(1, t);
      };
      return frac(0.9, 0.99) - frac(0.01, 0.1);
    });
  }

  function evaluate(img, q, hint, narrow) {
    const rect = warp(img, q, TPL.W, TPL.H);
    const fits = fitBlocks(rect, narrow);
    const blocks = blockCandidates(rect, fits);
    const pick = pickYear(blocks, hint);
    return { q, rect, fits, blocks, pick, year: pick.year, rate: pick.rate, viol: pick.viol };
  }

  function tryQuad(img, quad, opts) {
    const hint = opts.yearHint || new Date().getFullYear();
    let rots;
    if (opts.rot != null) rots = [opts.rot];
    else {
      const sc = orientationScores(img, quad);
      const order = [0, 1, 2, 3].sort((a, b) => sc[b] - sc[a]);
      rots = sc[order[1]] > sc[order[0]] * 0.6 ? [order[0], order[1]] : [order[0]];
    }
    let best = null;
    for (const k of rots) {
      const e = evaluate(img, rotateQuad(quad, k), hint, false);
      e.rot = k; e.quad = quad;
      if (!best || e.pick.tot < best.pick.tot) best = e;
    }
    // Ausrichtung anhand der gefundenen Raster nachbessern, solange die Gitterlinien besser getroffen werden
    for (let it = 0; it < 5; it++) {
      const q2 = refineQuad(best.q, best.fits);
      if (!q2) break;
      const e = evaluate(img, q2, hint, true);
      if (meanScore(e.fits) > meanScore(best.fits) + 0.15) { e.rot = best.rot; e.quad = quad; best = e; } else break;
    }
    const cl = classifyYear(best.blocks, best.pick, best.year);
    return finish(Object.assign(best, cl));
  }

  // ---------- Hauptfunktion ----------
  // opts: { quad, rot (0-3), yearHint }
  function analyze(img, opts) {
    opts = opts || {};
    if (opts.quad) return tryQuad(img, opts.quad, opts);
    const quad = detectFrame(img);
    return quad ? tryQuad(img, quad, opts) : null;
  }

  function reclassify(res, year) {
    const pick = Object.assign({ year }, selectPlacement(res.blocks, year));
    const cl = classifyYear(res.blocks, pick, year);
    return finish(Object.assign({}, res, cl, { pick, year, viol: pick.viol, rate: pick.rate }));
  }

  const api = { TPL, CLS, COLOR_NAMES, DEF_RGB, analyze, reclassify, detectFrame, warp, fitBlocks, rotateQuad, orientationScores };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.ColorPlan = api;
})(typeof self !== 'undefined' ? self : this);
