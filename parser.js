(function (root) {
  'use strict';

  const TYPES = ['Frühschicht', 'Spätschicht', 'Nachtschicht', 'Frei', 'Urlaub', 'Feiertag', 'Betriebsruhe', 'Z-Tage', 'O-Tage', 'Q-Tage'];
  const MONTH_NAMES = {
    januar: 1, janner: 1, februar: 2, marz: 3, maerz: 3, april: 4, mai: 5, juni: 6,
    juli: 7, august: 8, september: 9, oktober: 10, november: 11, dezember: 12,
    jan: 1, feb: 2, mar: 3, apr: 4, jun: 6, jul: 7, aug: 8, sep: 9, okt: 10, nov: 11, dez: 12
  };

  const pad = (n) => String(n).padStart(2, '0');
  const daysIn = (y, m) => new Date(y, m, 0).getDate();
  const makeKey = (y, m, d) => y + '-' + pad(m) + '-' + pad(d);
  const validDate = (y, m, d) => m >= 1 && m <= 12 && d >= 1 && d <= daysIn(y, m);

  function fold(s) {
    return String(s).toLowerCase()
      .replace(/ä/g, 'a').replace(/ö/g, 'o').replace(/ü/g, 'u').replace(/ß/g, 'ss')
      .replace(/[^a-z0-9]/g, '');
  }

  // Wort -> Schichttyp (inkl. gängiger Kürzel); null, wenn unbekannt
  function classify(word) {
    const f = fold(word);
    if (!f) return null;
    if (/^(betriebs?(ruhe|ferien|urlaub)|werks?(ruhe|ferien)|stillstand|anlagenstillstand)/.test(f) ||
      f === 'br' || f === 'bru' || f === 'betr' || f === 'ruhe') return 'Betriebsruhe';
    if (/^urlaub/.test(f) || f === 'u' || f === 'url') return 'Urlaub';
    if (/^[zoq]tag/.test(f)) return f[0].toUpperCase() + '-Tage';
    if (/^feiertag/.test(f) || f === 'ft') return 'Feiertag';
    if (/^fr(ue?|ii|i)h/.test(f) || f === 'f' || f === 'f1' || f === 'fs' || f === 'fd') return 'Frühschicht';
    if (/^sp(a|ae)t/.test(f) || f === 's' || f === 's2' || f === 'sd') return 'Spätschicht';
    if (/^nacht/.test(f) || f === 'n' || f === 'n3') return 'Nachtschicht';
    if (f === 'frei' || /^freizeit/.test(f) || f === 'x' || f === 'off') return 'Frei';
    return null;
  }

  function normalizeType(value) {
    if (typeof value !== 'string') return null;
    const f = fold(value);
    for (const t of TYPES) if (fold(t) === f) return t;
    return classify(value);
  }

  function typeFromHour(h) {
    if (h >= 4 && h <= 10) return 'Frühschicht';
    if (h >= 11 && h <= 18) return 'Spätschicht';
    if (h >= 19 || h <= 3) return 'Nachtschicht';
    return null;
  }

  function detectHeader(text) {
    const t = String(text).toLowerCase().replace(/ä/g, 'a').replace(/ö/g, 'o').replace(/ü/g, 'u');
    const out = {};
    let m = t.match(/\b(januar|janner|februar|marz|maerz|april|mai|juni|juli|august|september|oktober|november|dezember)\b\W{0,3}(20\d\d)?/);
    if (m) {
      out.month = MONTH_NAMES[m[1]];
      if (m[2]) out.year = +m[2];
    } else {
      m = t.match(/\b(jan|feb|mar|apr|jun|jul|aug|sep|okt|nov|dez)\.?\s*(20\d\d)\b/);
      if (m) { out.month = MONTH_NAMES[m[1]]; out.year = +m[2]; }
    }
    if (!out.month) {
      m = t.match(/\b(0?[1-9]|1[0-2])[\/.](20\d\d)\b/);
      if (m) { out.month = +m[1]; out.year = +m[2]; }
    }
    if (!out.year) {
      m = t.match(/\b(20\d\d)\b/);
      if (m) out.year = +m[1];
    }
    return out;
  }

  const DATE_RE = /\b(\d{1,2})\.\s?(\d{1,2})\.?(?:(\d{4}|\d{2})(?![\d:]))?/g;
  const RANGE_SEP = /^\s*(-|–|—|bis)\s*$/i;

  function expandRange(a, b) {
    const out = [];
    const start = new Date(a.y, a.m - 1, a.d);
    let end = new Date(b.y, b.m - 1, b.d);
    if (end < start && !b.explicitYear) end = new Date(b.y + 1, b.m - 1, b.d);
    for (let i = 0, cur = start; cur <= end && i < 62; i++) {
      out.push(makeKey(cur.getFullYear(), cur.getMonth() + 1, cur.getDate()));
      cur = new Date(cur.getFullYear(), cur.getMonth(), cur.getDate() + 1);
    }
    return out;
  }

  function parseLine(line, ctx) {
    let s = line.replace(/([A-Za-zÄÖÜäöüß])(\d)/g, '$1 $2');
    let timeType = null;
    s = s.replace(/\b(\d{1,2}):(\d{2})\s*(?:-|–|—|bis)\s*(\d{1,2}):(\d{2})/g, (m, h) => {
      if (!timeType) timeType = typeFromHour(+h);
      return ' ';
    });

    const found = [];
    let m;
    DATE_RE.lastIndex = 0;
    while ((m = DATE_RE.exec(s))) {
      const d = +m[1], mo = +m[2];
      let y = ctx.year, explicitYear = false;
      if (m[3]) { y = m[3].length === 2 ? 2000 + +m[3] : +m[3]; explicitYear = true; }
      if (!y || !validDate(y, mo, d)) continue;
      found.push({ y, m: mo, d, explicitYear, start: m.index, end: m.index + m[0].length });
    }
    if (!found.length) return [];

    const targets = [];
    for (let i = 0; i < found.length; i++) {
      const cur = found[i], next = found[i + 1];
      if (next && RANGE_SEP.test(s.slice(cur.end, next.start))) {
        targets.push(expandRange(cur, next));
        i++;
      } else {
        targets.push([makeKey(cur.y, cur.m, cur.d)]);
      }
    }

    let rest = s;
    for (let i = found.length - 1; i >= 0; i--) rest = rest.slice(0, found[i].start) + ' ' + rest.slice(found[i].end);
    const types = rest.split(/[\s,;|/()=:]+/).map(classify).filter(Boolean);
    if (!types.length && timeType) types.push(timeType);
    if (!types.length) return [];

    const out = [];
    const push = (keys, type) => keys.forEach((date) => out.push({ date, type }));
    if (targets.length === types.length) targets.forEach((k, i) => push(k, types[i]));
    else if (types.length === 1) targets.forEach((k) => push(k, types[0]));
    else if (targets.length === 1) push(targets[0], types[0]);
    return out;
  }

  function median(arr) {
    if (!arr.length) return null;
    const a = arr.slice().sort((x, y) => x - y);
    return a[Math.floor(a.length / 2)];
  }

  // Raster-/Tabellenlayout: Tageszahl + Schichtkürzel anhand der Position im Bild zuordnen
  function parseGrid(words, year, month) {
    const dim = daysIn(year, month);
    const box = (w) => {
      const b = w.bbox || w;
      return { x0: b.x0, y0: b.y0, x1: b.x1, y1: b.y1, cx: (b.x0 + b.x1) / 2, cy: (b.y0 + b.y1) / 2, w: b.x1 - b.x0, h: b.y1 - b.y0 };
    };
    const days = [], shifts = [];
    for (const w of words) {
      const txt = String(w.text || '').trim().replace(/\.$/, '');
      if (!txt) continue;
      const b = box(w);
      if (/^\d{1,2}$/.test(txt) && +txt >= 1 && +txt <= dim) days.push(Object.assign({ n: +txt }, b));
      else {
        const type = classify(txt);
        if (type) shifts.push(Object.assign({ type }, b));
      }
    }
    if (!days.length || !shifts.length) return [];

    const medH = median(days.map((d) => d.h)) || 20;
    const rows = [];
    days.slice().sort((a, b) => a.cy - b.cy).forEach((d) => {
      const row = rows.find((r) => Math.abs(r.cy - d.cy) < medH * 0.7);
      if (row) { row.items.push(d); row.cy = (row.cy * (row.items.length - 1) + d.cy) / row.items.length; }
      else rows.push({ cy: d.cy, items: [d] });
    });
    const gapsX = [];
    rows.forEach((r) => {
      const it = r.items.slice().sort((a, b) => a.cx - b.cx);
      for (let i = 1; i < it.length; i++) gapsX.push(it[i].cx - it[i - 1].cx);
    });
    const gapsY = [];
    for (let i = 1; i < rows.length; i++) gapsY.push(rows[i].cy - rows[i - 1].cy);
    const cellW = (gapsX.length >= 3 && median(gapsX)) || medH * 6;
    const cellH = (gapsY.length >= 2 && median(gapsY)) || medH * 4;

    const best = new Map();
    for (const s of shifts) {
      let pick = null;
      for (const d of days) {
        const dx = s.x0 - d.x1;
        let score = null;
        if (Math.abs(s.cy - d.cy) < Math.max(s.h, d.h) * 0.7 && dx > -d.w && dx < cellW * 0.9) {
          score = Math.max(dx, 0);
        } else {
          const dy = s.cy - d.cy;
          if (dy > 0 && dy < cellH * 1.1 && Math.abs(s.cx - d.cx) < cellW * 0.6) {
            score = dy + Math.abs(s.cx - d.cx) * 1.5 + cellH * 0.1;
          }
        }
        if (score !== null && (!pick || score < pick.score)) pick = { d, score };
      }
      if (pick) {
        const prev = best.get(pick.d.n);
        if (!prev || pick.score < prev.score) best.set(pick.d.n, { type: s.type, score: pick.score });
      }
    }
    return Array.from(best, ([n, v]) => ({ date: makeKey(year, month, n), type: v.type }));
  }

  // result: {text, words}; ctx: {year, month} (Ersatzwerte, falls im Foto nicht erkennbar)
  function parse(result, ctx) {
    const text = result.text || '';
    const header = detectHeader(text);
    const year = header.year || ctx.year;
    const month = header.month || ctx.month;
    const map = new Map();
    const add = (list) => list.forEach((e) => { if (!map.has(e.date)) map.set(e.date, e.type); });

    text.split(/\r?\n/).forEach((line) => add(parseLine(line, { year })));
    let mode = 'lines';
    if (!map.size && result.words && result.words.length && year && month) {
      add(parseGrid(result.words, year, month));
      mode = 'grid';
    }
    const entries = Array.from(map, ([date, type]) => ({ date, type })).sort((a, b) => (a.date < b.date ? -1 : 1));
    return { entries, mode, header };
  }

  const api = { TYPES, classify, normalizeType, detectHeader, parse, parseLine, parseGrid, makeKey, validDate, daysIn };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.ShiftParser = api;
})(typeof self !== 'undefined' ? self : this);
