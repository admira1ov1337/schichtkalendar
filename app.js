(() => {
  'use strict';

  const P = window.ShiftParser;
  const VERSION = 'v1.4';
  const STORAGE_KEY = 'schichtkalender.v1';

  const SHIFTS = [
    { name: 'Frühschicht', short: 'Früh', cls: 't-frueh', v: 'frueh', def: '#2e8b3a' },
    { name: 'Spätschicht', short: 'Spät', cls: 't-spaet', v: 'spaet', def: '#ffffff' },
    { name: 'Nachtschicht', short: 'Nacht', cls: 't-nacht', v: 'nacht', def: '#2a9a86' },
    { name: 'Frei', short: 'Frei', cls: 't-frei', v: 'frei', def: '#cf3a36' },
    { name: 'Urlaub', short: 'Urlaub', cls: 't-urlaub', v: 'urlaub', def: '#f5d90a' },
    { name: 'Feiertag', short: 'Feier', cls: 't-feier', v: 'feier', def: '#a3a0c4' },
    { name: 'Betriebsruhe', short: 'BR', cls: 't-betrieb', v: 'betrieb', def: '#64748b' },
    { name: 'Z-Tage', short: 'Z-Tag', cls: 't-z', v: 'z', def: '#8b5cf6' },
    { name: 'O-Tage', short: 'O-Tag', cls: 't-o', v: 'o', def: '#ec4899' },
    { name: 'Q-Tage', short: 'Q-Tag', cls: 't-q', v: 'q', def: '#0ea5e9' }
  ];
  const BY_NAME = Object.fromEntries(SHIFTS.map((s) => [s.name, s]));

  // ---------- Schichtfarben (eigene Auswahl oder aus dem Foto) ----------
  const COLOR_KEY = 'schichtkalender.colors.v1';
  let colors = (() => {
    try {
      const o = JSON.parse(localStorage.getItem(COLOR_KEY) || '{}');
      const clean = {};
      for (const s of SHIFTS) if (o[s.name] && /^#[0-9a-f]{6}$/i.test(o[s.name].hex)) clean[s.name] = { hex: o[s.name].hex.toLowerCase(), src: o[s.name].src === 'photo' ? 'photo' : 'user' };
      return clean;
    } catch (e) { return {}; }
  })();
  const shiftHex = (name) => (colors[name] ? colors[name].hex : BY_NAME[name].def);
  const rgbToHex = (rgb) => '#' + rgb.map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('');
  function textOn(hex) {
    const n = parseInt(hex.slice(1), 16), r = n >> 16, g = (n >> 8) & 255, b = n & 255;
    return (0.299 * r + 0.587 * g + 0.114 * b) > 150 ? '#0f172a' : '#ffffff';
  }
  function applyColors() {
    const st = document.documentElement.style;
    for (const s of SHIFTS) {
      const hex = shiftHex(s.name);
      st.setProperty('--' + s.v + '-bg', hex);
      st.setProperty('--' + s.v + '-fg', textOn(hex));
    }
  }
  function saveColors() {
    try { localStorage.setItem(COLOR_KEY, JSON.stringify(colors)); } catch (e) { /* Speicher voll */ }
  }
  applyColors();
  const MONTHS = ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember'];
  const WEEKDAYS = ['Sonntag', 'Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag'];

  const $ = (id) => document.getElementById(id);
  const pad = (n) => String(n).padStart(2, '0');
  const keyOf = (date) => date.getFullYear() + '-' + pad(date.getMonth() + 1) + '-' + pad(date.getDate());
  const dateOfKey = (k) => { const [y, m, d] = k.split('-').map(Number); return new Date(y, m - 1, d); };
  const longDate = (date) => WEEKDAYS[date.getDay()] + ', ' + date.getDate() + '. ' + MONTHS[date.getMonth()] + ' ' + date.getFullYear();
  const shortDate = (date) => pad(date.getDate()) + '.' + pad(date.getMonth() + 1) + '.' + pad(date.getFullYear() % 100);

  // ---------- Daten ----------
  function sanitize(obj) {
    const clean = {};
    let skipped = 0;
    if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return { clean, skipped, invalid: true };
    for (const [k, v] of Object.entries(obj)) {
      const type = P.normalizeType(v);
      const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(k);
      if (type && m && P.validDate(+m[1], +m[2], +m[3])) clean[k] = type;
      else skipped++;
    }
    return { clean, skipped, invalid: false };
  }

  let data = (() => {
    try { return sanitize(JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}')).clean; }
    catch (e) { return {}; }
  })();

  function persist() {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(data)); }
    catch (e) { toast('Speichern auf dem Gerät nicht möglich', true); }
  }

  // ---------- Ansicht ----------
  let today = new Date();
  let view = { y: today.getFullYear(), m: today.getMonth() };

  function render(dir) {
    $('monthLabel').textContent = MONTHS[view.m] + ' ' + view.y;
    const grid = $('grid');
    const first = new Date(view.y, view.m, 1);
    const offset = (first.getDay() + 6) % 7;
    const dim = new Date(view.y, view.m + 1, 0).getDate();
    const total = Math.ceil((offset + dim) / 7) * 7;
    const todayKey = keyOf(today);
    const frag = document.createDocumentFragment();

    for (let i = 0; i < total; i++) {
      const d = new Date(view.y, view.m, 1 - offset + i);
      const key = keyOf(d);
      const type = data[key];
      const shift = type && BY_NAME[type];
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.dataset.date = key;
      btn.className = 'cell' +
        (d.getMonth() !== view.m ? ' out' : '') +
        (key === todayKey ? ' today' : '') +
        (d.getDay() === 0 || d.getDay() === 6 ? ' weekend' : '') +
        (shift ? ' ' + shift.cls : '');
      btn.setAttribute('aria-label', longDate(d) + ': ' + (type || 'keine Schicht'));
      const num = document.createElement('span');
      num.className = 'num';
      num.textContent = d.getDate();
      const lbl = document.createElement('span');
      lbl.className = 'lbl';
      lbl.textContent = shift ? shift.short : '';
      btn.append(num, lbl);
      frag.appendChild(btn);
    }
    grid.replaceChildren(frag);

    if (dir) {
      grid.classList.remove('slide-next', 'slide-prev');
      void grid.offsetWidth;
      grid.classList.add(dir > 0 ? 'slide-next' : 'slide-prev');
    }
    renderLegend();
    $('hint').textContent = Object.keys(data).length
      ? 'Tag antippen zum Ändern · nach links/rechts wischen für den Monatswechsel'
      : 'Noch keine Schichten. Tippe auf „Änderung hinzufügen“ oder importiere ein Foto.';
  }

  function renderLegend() {
    const counts = Object.fromEntries(SHIFTS.map((s) => [s.name, 0]));
    const prefix = view.y + '-' + pad(view.m + 1) + '-';
    for (const [k, v] of Object.entries(data)) if (k.startsWith(prefix) && counts[v] !== undefined) counts[v]++;
    const frag = document.createDocumentFragment();
    for (const s of SHIFTS) {
      const row = document.createElement('div');
      row.className = 'leg ' + s.cls;
      const dot = document.createElement('i');
      const name = document.createElement('span');
      name.textContent = s.name;
      const n = document.createElement('b');
      n.textContent = counts[s.name];
      row.append(dot, name, n);
      frag.appendChild(row);
    }
    $('legend').replaceChildren(frag);
  }

  function gotoMonth(y, m, dir) {
    view = { y, m };
    render(dir);
  }
  function shiftMonth(delta) {
    const d = new Date(view.y, view.m + delta, 1);
    gotoMonth(d.getFullYear(), d.getMonth(), delta);
  }

  $('prev').onclick = () => shiftMonth(-1);
  $('next').onclick = () => shiftMonth(1);
  $('btnToday').onclick = () => {
    today = new Date();
    const dir = today.getFullYear() * 12 + today.getMonth() - (view.y * 12 + view.m);
    gotoMonth(today.getFullYear(), today.getMonth(), Math.sign(dir));
  };

  let touch = null;
  const cal = $('cal');
  cal.addEventListener('touchstart', (e) => {
    const t = e.touches[0];
    touch = e.touches.length === 1 ? { x: t.clientX, y: t.clientY } : null;
  }, { passive: true });
  cal.addEventListener('touchend', (e) => {
    if (!touch) return;
    const t = e.changedTouches[0];
    const dx = t.clientX - touch.x, dy = t.clientY - touch.y;
    touch = null;
    if (Math.abs(dx) > 55 && Math.abs(dy) < 45) shiftMonth(dx < 0 ? 1 : -1);
  }, { passive: true });

  $('grid').addEventListener('click', (e) => {
    const cell = e.target.closest('.cell');
    if (cell) openDay(cell.dataset.date);
  });

  // ---------- Toast / Dialog ----------
  let toastTimer;
  function toast(msg, isErr) {
    const el = $('toast');
    el.textContent = msg;
    el.classList.toggle('err', !!isErr);
    el.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove('show'), 2400);
  }

  function ask(title, text, buttons) {
    return new Promise((resolve) => {
      $('dlgTitle').textContent = title;
      $('dlgText').textContent = text;
      const box = $('dlgBtns');
      box.replaceChildren();
      buttons.forEach((b) => {
        const el = document.createElement('button');
        el.type = 'button';
        el.className = 'btn' + (b.kind ? ' ' + b.kind : '');
        el.textContent = b.label;
        el.onclick = () => { $('dialogWrap').hidden = true; resolve(b.value); };
        box.appendChild(el);
      });
      $('dialogWrap').hidden = false;
    });
  }

  // ---------- Sheets ----------
  let openId = null;
  function openSheet(id) {
    if (openId) $('sheet-' + openId).hidden = true;
    openId = id;
    $('backdrop').hidden = false;
    $('sheet-' + id).hidden = false;
    $('sheet-' + id).scrollTop = 0;
    document.body.style.overflow = 'hidden';
  }
  function closeSheet() {
    if (!openId) return;
    if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
    $('sheet-' + openId).hidden = true;
    $('backdrop').hidden = true;
    openId = null;
    document.body.style.overflow = '';
  }
  $('backdrop').onclick = closeSheet;
  document.querySelectorAll('[data-close]').forEach((b) => (b.onclick = closeSheet));
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeSheet(); });

  function shiftButton(s, extra) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'opt ' + s.cls + (extra || '');
    b.dataset.type = s.name;
    b.textContent = s.name;
    return b;
  }

  function setShift(key, type) {
    if (type) data[key] = type;
    else delete data[key];
  }

  // ---------- Tag bearbeiten ----------
  let dayKey = null;
  function openDay(key) {
    dayKey = key;
    const date = dateOfKey(key);
    const cur = data[key];
    $('dayTitle').textContent = longDate(date);
    $('daySub').textContent = cur ? 'Aktuell: ' + cur : 'Noch keine Schicht eingetragen';
    const box = $('dayOpts');
    box.replaceChildren();
    SHIFTS.forEach((s) => {
      const b = shiftButton(s, s.name === cur ? ' current' : '');
      if (s.name === cur) b.textContent = '✓ ' + s.name;
      box.appendChild(b);
    });
    $('dayDelete').hidden = !cur;
    openSheet('day');
  }
  $('dayOpts').addEventListener('click', (e) => {
    const b = e.target.closest('.opt');
    if (!b || !dayKey) return;
    setShift(dayKey, b.dataset.type);
    persist();
    render();
    toast(shortDate(dateOfKey(dayKey)) + ' → ' + b.dataset.type);
    closeSheet();
  });
  $('dayDelete').onclick = () => {
    if (!dayKey) return;
    setShift(dayKey, null);
    persist();
    render();
    toast('Schicht gelöscht');
    closeSheet();
  };

  // ---------- Schnelles Bearbeiten ----------
  const qDate = $('qDate'), qTo = $('qTo'), qInfo = $('qDateInfo');

  function formatDateStr(raw) {
    const v = raw.replace(/[^\d./-]/g, '').replace(/[/-]/g, '.');
    const parts = v.split('.');
    // Manuell mit Punkten getippt (z. B. 1.12.26): unverändert lassen
    if (parts.slice(0, -1).some((p) => p.length === 1)) return v;
    const digits = v.replace(/\./g, '').slice(0, 8);
    let out = digits.slice(0, 2);
    if (digits.length > 2) out += '.' + digits.slice(2, 4);
    if (digits.length > 4) out += '.' + digits.slice(4);
    return out;
  }
  function formatDateInput(el) { el.value = formatDateStr(el.value); }

  // Liste aus Daten: Ziffern werden automatisch zu TT.MM.JJ, getrennt durch ", "
  function formatDateList(raw) {
    const trailing = /[,;\s]$/.test(raw);
    const out = [];
    raw.split(/[,;\s]+/).filter(Boolean).forEach((tok) => {
      if (/^\d+$/.test(tok) || /^\d{2}\.\d{2}(\.\d*)?$/.test(tok)) {
        let d = tok.replace(/\./g, '');
        while (d.length) {
          // 6 Ziffern = TT.MM.JJ; beginnt das Jahr mit „20“, bis zu 8 Ziffern (TT.MM.JJJJ)
          const len = d.length > 6 && d.slice(4, 6) !== '20' ? 6 : Math.min(d.length, 8);
          out.push(formatDateStr(d.slice(0, len)));
          d = d.slice(len);
        }
      } else out.push(formatDateStr(tok));
    });
    return out.join(', ') + (trailing && out.length ? ', ' : '');
  }

  function parseDate(str) {
    const m = /^(\d{1,2})\.(\d{1,2})(?:\.(\d{2}|\d{4}))?\.?$/.exec(str.trim());
    if (!m) return null;
    const y = m[3] ? (m[3].length === 2 ? 2000 + +m[3] : +m[3]) : view.y;
    if (!P.validDate(y, +m[2], +m[1])) return null;
    return new Date(y, +m[2] - 1, +m[1]);
  }

  function updateQuickInfo() {
    const val = qDate.value.trim();
    if (!val) { qInfo.textContent = ''; qInfo.className = 'info'; return; }
    const d = parseDate(val);
    if (d) {
      qInfo.className = 'info ok';
      qInfo.textContent = longDate(d) + (data[keyOf(d)] ? ' · aktuell: ' + data[keyOf(d)] : '');
    } else if (val.replace(/\D/g, '').length >= 6) {
      qInfo.className = 'info err';
      qInfo.textContent = 'Ungültiges Datum';
    } else {
      qInfo.className = 'info';
      qInfo.textContent = '';
    }
  }

  function onQuickInput(el, next) {
    formatDateInput(el);
    el.classList.remove('bad');
    updateQuickInfo();
    if (el.value.length === 8 && parseDate(el.value)) {
      if (next) next.focus();
      else el.blur();
    }
  }
  qDate.addEventListener('input', () => onQuickInput(qDate, $('qToWrap').hidden ? null : qTo));
  qTo.addEventListener('input', () => onQuickInput(qTo, null));

  function setQuickDate(offsetDays) {
    const d = new Date();
    d.setDate(d.getDate() + offsetDays);
    qDate.value = shortDate(d);
    qDate.classList.remove('bad');
    updateQuickInfo();
    qDate.blur();
  }
  document.querySelectorAll('[data-q]').forEach((b) => (b.onclick = () => setQuickDate(+b.dataset.q)));
  $('qRangeToggle').onclick = () => {
    const wrap = $('qToWrap');
    wrap.hidden = !wrap.hidden;
    $('qRangeToggle').classList.toggle('on', !wrap.hidden);
    if (wrap.hidden) qTo.value = '';
    else qTo.focus();
  };

  function buildQuickOpts() {
    const box = $('qOpts');
    SHIFTS.forEach((s) => box.appendChild(shiftButton(s)));
    const del = document.createElement('button');
    del.type = 'button';
    del.className = 'opt none';
    del.dataset.type = '';
    del.textContent = 'Schicht löschen';
    box.appendChild(del);
  }

  $('qOpts').addEventListener('click', (e) => {
    const b = e.target.closest('.opt');
    if (!b) return;
    const from = parseDate(qDate.value);
    if (!from) {
      qDate.classList.add('bad');
      qInfo.className = 'info err';
      qInfo.textContent = 'Bitte zuerst ein Datum eingeben (TT.MM.JJ)';
      qDate.focus();
      return;
    }
    let to = from;
    if (!$('qToWrap').hidden && qTo.value.trim()) {
      to = parseDate(qTo.value);
      if (!to || to < from) {
        qTo.classList.add('bad');
        qInfo.className = 'info err';
        qInfo.textContent = 'Das Enddatum muss gültig und nach dem Startdatum liegen';
        qTo.focus();
        return;
      }
    }
    const type = b.dataset.type || null;
    let count = 0;
    for (let d = new Date(from); d <= to && count < 366; d = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1)) {
      setShift(keyOf(d), type);
      count++;
    }
    persist();
    gotoMonth(from.getFullYear(), from.getMonth());
    const range = count > 1 ? shortDate(from) + ' – ' + shortDate(to) : shortDate(from);
    toast(range + (type ? ' → ' + type : ' gelöscht'));
    qDate.value = '';
    qTo.value = '';
    updateQuickInfo();
    qDate.focus();
  });

  $('tabAdd').onclick = () => {
    qDate.value = '';
    qTo.value = '';
    qDate.classList.remove('bad');
    qTo.classList.remove('bad');
    $('qToWrap').hidden = true;
    $('qRangeToggle').classList.remove('on');
    updateQuickInfo();
    openSheet('quick');
    setTimeout(() => qDate.focus(), 320);
  };

  // ---------- Urlaub hinzufügen (mehrere Tage per Komma) ----------
  const vacInput = $('vacInput'), vacInfo = $('vacInfo'), vacApply = $('vacApply');
  let vacDates = [];

  function parseVacation() {
    const toks = vacInput.value.split(/[,;\s]+/).filter(Boolean);
    const ok = new Map(), bad = [];
    toks.forEach((t) => { const d = parseDate(t); if (d) ok.set(keyOf(d), d); else bad.push(t); });
    vacDates = Array.from(ok.values()).sort((a, b) => a - b);
    return { bad, count: vacDates.length };
  }
  function updateVacation() {
    const { bad, count } = parseVacation();
    if (bad.length) {
      vacInfo.className = 'info err';
      vacInfo.textContent = 'Ungültig: ' + bad.join(', ');
    } else if (count) {
      vacInfo.className = 'info ok';
      vacInfo.textContent = count + (count === 1 ? ' Tag' : ' Tage') + ': ' + shortDate(vacDates[0]) + (count > 1 ? ' … ' + shortDate(vacDates[count - 1]) : '');
    } else { vacInfo.className = 'info'; vacInfo.textContent = ''; }
    vacApply.disabled = !count || !!bad.length;
    vacApply.textContent = count ? 'Als Urlaub eintragen (' + count + ')' : 'Als Urlaub eintragen';
  }
  vacInput.addEventListener('input', () => {
    const f = formatDateList(vacInput.value);
    if (f !== vacInput.value) { vacInput.value = f; vacInput.setSelectionRange(f.length, f.length); }
    updateVacation();
  });
  $('qVacation').onclick = () => {
    vacInput.value = qDate.value.trim() && parseDate(qDate.value) ? shortDate(parseDate(qDate.value)) + ', ' : '';
    updateVacation();
    openSheet('vacation');
    setTimeout(() => vacInput.focus(), 320);
  };
  $('vacBack').onclick = () => { openSheet('quick'); };
  vacApply.onclick = () => {
    if (!parseVacation().count) return;
    vacDates.forEach((d) => setShift(keyOf(d), 'Urlaub'));
    persist();
    gotoMonth(vacDates[0].getFullYear(), vacDates[0].getMonth());
    const n = vacDates.length;
    closeSheet();
    toast(n + (n === 1 ? ' Tag' : ' Tage') + ' als Urlaub eingetragen');
  };

  // ---------- Foto-Import ----------
  let photoFile = null;
  let photoUrl = null;
  let worker = null;
  let reviewEntries = [];
  let work = null; // Farbbild (max. 1600 px) für die Farbplan-Erkennung
  let cp = null; // aktuelles Farbplan-Ergebnis
  let cpMapping = [];
  const STEPS = ['photoStep1', 'photoStepColor', 'photoStepCorners', 'photoStep2'];
  const showStep = (id) => { STEPS.forEach((s) => { $(s).hidden = s !== id; }); $('sheet-photo').scrollTop = 0; };
  const tick = () => new Promise((r) => setTimeout(r, 30));

  const pMonth = $('pMonth'), pYear = $('pYear');
  MONTHS.forEach((m, i) => pMonth.appendChild(new Option(m, i + 1)));

  function resetPhoto() {
    photoFile = null;
    work = null;
    cp = null;
    cpMapping = [];
    if (photoUrl) URL.revokeObjectURL(photoUrl);
    photoUrl = null;
    $('photoInput').value = '';
    $('photoPreview').hidden = true;
    $('photoGo').disabled = true;
    $('photoProgress').hidden = true;
    showStep('photoStep1');
    $('photoPick').textContent = 'Foto aufnehmen / auswählen';
    pMonth.value = view.m + 1;
    pYear.value = view.y;
  }

  $('tabPhoto').onclick = () => { resetPhoto(); openSheet('photo'); };

  $('photoInput').onchange = (e) => {
    const f = e.target.files && e.target.files[0];
    if (!f) return;
    photoFile = f;
    work = null;
    cp = null;
    if (photoUrl) URL.revokeObjectURL(photoUrl);
    photoUrl = URL.createObjectURL(f);
    $('photoPreview').src = photoUrl;
    $('photoPreview').hidden = false;
    $('photoGo').disabled = false;
    $('photoPick').textContent = 'Anderes Foto wählen';
  };

  function loadScript(src) {
    return new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = src;
      s.onload = resolve;
      s.onerror = () => reject(new Error('Skript konnte nicht geladen werden'));
      document.head.appendChild(s);
    });
  }

  function loadImage(url) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error('Bild konnte nicht gelesen werden'));
      img.src = url;
    });
  }

  // Skalieren + Graustufen + Kontrast strecken verbessert die Erkennung deutlich
  async function prepareCanvas(url) {
    const img = await loadImage(url);
    const long = Math.max(img.naturalWidth, img.naturalHeight);
    const scale = long > 2400 ? 2400 / long : long < 1600 ? 1600 / long : 1;
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(img.naturalWidth * scale);
    canvas.height = Math.round(img.naturalHeight * scale);
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    const im = ctx.getImageData(0, 0, canvas.width, canvas.height);
    const px = im.data;
    const hist = new Uint32Array(256);
    for (let i = 0; i < px.length; i += 4) {
      const g = (px[i] * 77 + px[i + 1] * 150 + px[i + 2] * 29) >> 8;
      px[i] = g;
      hist[g]++;
    }
    const total = canvas.width * canvas.height;
    let lo = 0, hi = 255, acc = 0;
    for (let i = 0; i < 256; i++) { acc += hist[i]; if (acc > total * 0.02) { lo = i; break; } }
    acc = 0;
    for (let i = 255; i >= 0; i--) { acc += hist[i]; if (acc > total * 0.02) { hi = i; break; } }
    const range = Math.max(hi - lo, 1);
    for (let i = 0; i < px.length; i += 4) {
      const v = Math.max(0, Math.min(255, ((px[i] - lo) * 255) / range));
      px[i] = px[i + 1] = px[i + 2] = v;
    }
    ctx.putImageData(im, 0, 0);
    return canvas;
  }

  let progressHandler = () => {};
  async function getWorker() {
    if (worker) return worker;
    if (!window.Tesseract) await loadScript('vendor/tesseract/tesseract.min.js');
    const base = new URL('vendor/tesseract/', document.baseURI).href;
    worker = await window.Tesseract.createWorker('deu', 1, {
      workerPath: base + 'worker.min.js',
      corePath: base,
      langPath: base,
      gzip: false,
      cacheMethod: 'none',
      logger: (m) => progressHandler(m)
    });
    return worker;
  }

  function wordsOf(d) {
    if (d.words && d.words.length) return d.words;
    const out = [];
    (d.blocks || []).forEach((b) => (b.paragraphs || []).forEach((p) => (p.lines || []).forEach((l) => (l.words || []).forEach((w) => out.push(w)))));
    return out;
  }

  function setProgress(pct, text) {
    $('photoBar').style.width = Math.max(2, Math.min(100, pct)) + '%';
    $('photoStatus').textContent = text;
  }

  $('photoGo').onclick = async () => {
    if (!photoFile) return;
    const go = $('photoGo');
    go.disabled = true;
    $('photoProgress').hidden = false;
    setProgress(3, 'Bild wird vorbereitet …');
    try {
      await tick();
      work = await loadWork(photoUrl);
      setProgress(10, 'Farbplan wird gesucht …');
      await tick();
      cp = null;
      try {
        if (!CP) { await loadScript('colorplan.js'); CP = window.ColorPlan; }
        cp = CP.analyze(work.img, { yearHint: parseInt(pYear.value, 10) || view.y });
      } catch (e) { console.error(e); }
      if (cp && (cp.ok || looksColored(cp))) {
        setProgress(100, 'Fertig');
        showColorReview();
        return;
      }
      setProgress(15, 'Kein Farbplan – Text wird gesucht …');
      const canvas = await prepareCanvas(photoUrl);
      progressHandler = (m) => {
        if (m.status === 'recognizing text') setProgress(25 + m.progress * 70, 'Text wird erkannt … ' + Math.round(m.progress * 100) + ' %');
        else if (/language/.test(m.status)) setProgress(12, 'Sprachdaten werden geladen …');
        else if (/core|initializ/.test(m.status)) setProgress(8, 'Texterkennung wird gestartet …');
      };
      setProgress(6, 'Texterkennung wird geladen …');
      const w = await getWorker();
      const ctx = {
        year: parseInt(pYear.value, 10) || view.y,
        month: parseInt(pMonth.value, 10) || view.m + 1
      };
      await w.setParameters({ tessedit_pageseg_mode: '3' });
      let res = (await w.recognize(canvas)).data;
      let parsed = P.parse({ text: res.text, words: wordsOf(res) }, ctx);
      if (parsed.entries.length < 3) {
        setProgress(30, 'Zweiter Durchlauf (Tabellenlayout) …');
        await w.setParameters({ tessedit_pageseg_mode: '11' });
        const res2 = (await w.recognize(canvas)).data;
        const parsed2 = P.parse({ text: res2.text, words: wordsOf(res2) }, ctx);
        if (parsed2.entries.length > parsed.entries.length) { parsed = parsed2; res = res2; }
      }
      setProgress(100, 'Fertig');
      if (!parsed.entries.length && work) {
        // Weder Farbplan noch Text sicher erkannt: Ecken des Plans von Hand setzen lassen
        setProgress(100, 'Fertig');
        $('cornerHint').textContent = 'Der Plan wurde nicht automatisch gefunden. Ziehe die vier Punkte auf die Ecken des Plans (äußerer, schwarzer Rahmen) und tippe auf „Erkennen“.';
        openCorners(cp && cp.quad);
        $('photoProgress').hidden = true;
        return;
      }
      showReview(parsed, res.text || '');
    } catch (err) {
      console.error(err);
      toast('Erkennung fehlgeschlagen: ' + (err && err.message ? err.message : 'unbekannter Fehler'), true);
      $('photoProgress').hidden = true;
    } finally {
      go.disabled = !photoFile;
    }
  };

  function showReview(parsed, rawText) {
    reviewEntries = parsed.entries.map((e) => ({ date: e.date, type: e.type, on: true }));
    $('photoRaw').textContent = rawText.trim() || '(kein Text erkannt)';
    const list = $('photoList');
    list.replaceChildren();
    reviewEntries.forEach((e, i) => {
      const row = document.createElement('div');
      row.className = 'prow';
      const cb = document.createElement('input');
      cb.type = 'checkbox';
      cb.checked = true;
      cb.setAttribute('aria-label', 'Eintrag übernehmen');
      cb.onchange = () => { e.on = cb.checked; updateApplyLabel(); };
      const d = document.createElement('div');
      d.className = 'd';
      const date = dateOfKey(e.date);
      d.textContent = WEEKDAYS[date.getDay()].slice(0, 2) + ', ' + shortDate(date);
      if (data[e.date] && data[e.date] !== e.type) {
        const small = document.createElement('small');
        small.textContent = 'bisher: ' + data[e.date];
        d.appendChild(small);
      }
      const sel = document.createElement('select');
      SHIFTS.forEach((s) => sel.appendChild(new Option(s.name, s.name)));
      sel.value = e.type;
      sel.className = BY_NAME[e.type].cls;
      sel.setAttribute('aria-label', 'Schicht');
      sel.onchange = () => { e.type = sel.value; sel.className = BY_NAME[e.type].cls; };
      row.append(cb, d, sel);
      list.appendChild(row);
    });
    const n = reviewEntries.length;
    const hd = parsed.header;
    $('photoSummary').textContent = n
      ? n + (n === 1 ? ' Schicht erkannt' : ' Schichten erkannt') + (hd.month ? ' · ' + MONTHS[hd.month - 1] + (hd.year ? ' ' + hd.year : '') : '') + ' – bitte prüfen:'
      : 'Keine Schichten erkannt. Tipp: Foto gerade, scharf und gut beleuchtet aufnehmen; Datum (z. B. 01.12.) und Schicht (Früh/Spät/Nacht/Frei/Urlaub oder F/S/N) müssen sichtbar sein. Alternativ Monat/Jahr korrekt einstellen.';
    showStep('photoStep2');
    $('photoApply').hidden = !n;
    $('photoManual').hidden = !!n;
    updateApplyLabel();
  }

  function updateApplyLabel() {
    const n = reviewEntries.filter((e) => e.on).length;
    $('photoApply').textContent = 'Übernehmen (' + n + ')';
    $('photoApply').disabled = !n;
  }

  $('photoBack').onclick = () => {
    showStep('photoStep1');
    $('photoProgress').hidden = true;
  };

  // ---------- Farbplan (Jahreskalender mit farbigen Feldern) ----------
  let CP = window.ColorPlan;
  // Standard-Zuordnung in der Reihenfolge der Farbklassen: Grün, Weiß, Türkis, Rot, Grau-Violett, Gelb
  const CP_DEFAULT = ['Frühschicht', 'Spätschicht', 'Nachtschicht', 'Frei', 'Feiertag', 'Urlaub'];
  const cpName = (i) => (CP.COLOR_NAMES[i] || 'Weitere Farbe ' + (i - CP.COLOR_NAMES.length + 1));
  // Ein Plan gilt als Farbplan, wenn deutlich mehr als nur Weiß erkannt wurde
  const looksColored = (r) => {
    const total = r.counts.reduce((a, b) => a + b, 0) || 1;
    return (total - r.counts[1]) / total >= 0.3 && r.counts.filter((n) => n >= 3).length >= 3;
  };

  async function loadWork(url) {
    const img = await loadImage(url);
    const long = Math.max(img.naturalWidth, img.naturalHeight);
    const scale = long > 1600 ? 1600 / long : 1;
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(img.naturalWidth * scale);
    canvas.height = Math.round(img.naturalHeight * scale);
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    return { canvas, img: ctx.getImageData(0, 0, canvas.width, canvas.height) };
  }

  function drawColorPreview() {
    const cv = $('cpCanvas');
    const r = cp.rect;
    cv.width = r.width;
    cv.height = r.height;
    const ctx = cv.getContext('2d');
    ctx.putImageData(new ImageData(r.data, r.width, r.height), 0, 0);
    ctx.lineWidth = 3;
    ctx.strokeStyle = '#ffffff';
    cp.cells.forEach((c) => {
      const type = c.cls >= 0 ? cpMapping[c.cls] : '';
      ctx.beginPath();
      ctx.arc(c.x, c.y, 10, 0, Math.PI * 2);
      ctx.fillStyle = type ? shiftHex(type) : '#000000';
      ctx.fill();
      ctx.stroke();
    });
  }

  function renderCpMap() {
    const box = $('cpMap');
    box.replaceChildren();
    cp.counts.forEach((count, i) => {
      if (i >= 6 && !count) return;
      const name = cpName(i);
      const row = document.createElement('div');
      row.className = 'cprow';
      const sw = document.createElement('i');
      sw.className = 'sw';
      sw.style.background = rgbToHex(cp.classRgb[i]);
      const nm = document.createElement('div');
      nm.className = 'nm';
      nm.textContent = name;
      const small = document.createElement('small');
      small.textContent = count + (count === 1 ? ' Tag' : ' Tage');
      nm.appendChild(small);
      const sel = document.createElement('select');
      SHIFTS.forEach((s) => sel.appendChild(new Option(s.name, s.name)));
      sel.appendChild(new Option('Nicht übernehmen', ''));
      sel.value = cpMapping[i] || '';
      sel.setAttribute('aria-label', 'Schicht für ' + name);
      sel.onchange = () => { cpMapping[i] = sel.value; updateCpApply(); drawColorPreview(); };
      row.append(sw, nm, sel);
      box.appendChild(row);
    });
  }

  function updateCpApply() {
    const n = cp.cells.filter((c) => c.cls >= 0 && cpMapping[c.cls]).length;
    $('cpApply').textContent = 'Übernehmen (' + n + ')';
    $('cpApply').disabled = !n;
  }

  function fillCpYears() {
    const sel = $('cpYear');
    sel.replaceChildren();
    const from = Math.min(cp.year, new Date().getFullYear()) - 2, to = Math.max(cp.year, new Date().getFullYear()) + 6;
    for (let y = from; y <= to; y++) sel.appendChild(new Option(y, y));
    sel.value = cp.year;
  }

  function showColorReview() {
    if (!cpMapping.length) cpMapping = CP_DEFAULT.slice();
    const days = cp.cells.length;
    $('cpSummary').textContent = cp.ok
      ? 'Farbplan erkannt: ' + days + ' Tage für ' + cp.year + ' – bitte prüfen:'
      : '⚠ Erkennung unsicher (' + days + ' Tage für ' + cp.year + ') – bitte Vorschau prüfen oder „Ausrichtung anpassen“ tippen:';
    fillCpYears();
    renderCpMap();
    drawColorPreview();
    updateCpApply();
    showStep('photoStepColor');
    $('photoProgress').hidden = true;
  }

  $('cpYear').onchange = () => {
    cp = CP.reclassify(cp, parseInt($('cpYear').value, 10));
    showColorReview();
  };
  $('cpBack').onclick = () => { showStep('photoStep1'); $('photoProgress').hidden = true; };
  $('cpZoom').onclick = () => {
    const zoom = $('cpWrap').classList.toggle('zoom');
    $('cpZoom').textContent = zoom ? 'Vorschau verkleinern' : 'Vorschau vergrößern';
    $('cpZoom').classList.toggle('on', zoom);
  };
  $('cpAdjust').onclick = () => openCorners(cp && cp.quad);
  $('photoManual').onclick = () => openCorners(cp && cp.quad);

  $('cpApply').onclick = () => {
    let n = 0;
    cp.cells.forEach((c) => {
      const type = c.cls >= 0 ? cpMapping[c.cls] : '';
      if (type) { setShift(c.date, type); n++; }
    });
    // Farben aus dem Foto übernehmen – nur für Schichten ohne eigene (selbst gewählte) Farbe
    if ($('cpTakeColors').checked) {
      cpMapping.forEach((type, i) => {
        if (!type || !cp.counts[i] || (colors[type] && colors[type].src === 'user')) return;
        colors[type] = { hex: rgbToHex(cp.classRgb[i]), src: 'photo' };
      });
      saveColors();
      applyColors();
    }
    persist();
    const now = new Date();
    gotoMonth(cp.year, now.getFullYear() === cp.year ? now.getMonth() : 0);
    closeSheet();
    toast(n + ' Tage für ' + cp.year + ' übernommen');
  };

  // Ecken manuell setzen
  let corners = [];
  let dragIdx = -1;
  const cornerCv = $('cornerCanvas'), loupe = $('loupe');

  function openCorners(q) {
    if (!work) return;
    const w = work.canvas.width, h = work.canvas.height;
    corners = (q || [[w * 0.08, h * 0.08], [w * 0.92, h * 0.08], [w * 0.92, h * 0.92], [w * 0.08, h * 0.92]]).map((p) => p.slice());
    cornerCv.width = w;
    cornerCv.height = h;
    showStep('photoStepCorners');
    drawCorners();
  }

  function drawCorners() {
    const ctx = cornerCv.getContext('2d');
    const s = cornerCv.width / (cornerCv.getBoundingClientRect().width || 340);
    ctx.drawImage(work.canvas, 0, 0);
    ctx.lineWidth = 2.5 * s;
    ctx.strokeStyle = '#22d3ee';
    ctx.beginPath();
    corners.forEach((p, i) => (i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1])));
    ctx.closePath();
    ctx.stroke();
    corners.forEach((p, i) => {
      ctx.beginPath();
      ctx.arc(p[0], p[1], 9 * s, 0, Math.PI * 2);
      ctx.fillStyle = i === dragIdx ? '#f43f5e' : 'rgba(34, 211, 238, .55)';
      ctx.fill();
      ctx.lineWidth = 2 * s;
      ctx.strokeStyle = '#ffffff';
      ctx.stroke();
    });
  }

  function drawLoupe(p) {
    const lc = loupe.getContext('2d');
    const size = 64;
    lc.fillStyle = '#000';
    lc.fillRect(0, 0, loupe.width, loupe.height);
    lc.drawImage(work.canvas, p[0] - size / 2, p[1] - size / 2, size, size, 0, 0, loupe.width, loupe.height);
    lc.strokeStyle = '#f43f5e';
    lc.lineWidth = 2;
    lc.beginPath();
    lc.moveTo(loupe.width / 2, 0); lc.lineTo(loupe.width / 2, loupe.height);
    lc.moveTo(0, loupe.height / 2); lc.lineTo(loupe.width, loupe.height / 2);
    lc.stroke();
  }

  function pointerPos(e) {
    const r = cornerCv.getBoundingClientRect();
    return [(e.clientX - r.left) * cornerCv.width / r.width, (e.clientY - r.top) * cornerCv.height / r.height];
  }

  cornerCv.addEventListener('pointerdown', (e) => {
    const p = pointerPos(e);
    const s = cornerCv.width / cornerCv.getBoundingClientRect().width;
    let best = -1, bd = 48 * s;
    corners.forEach((c, i) => { const d = Math.hypot(c[0] - p[0], c[1] - p[1]); if (d < bd) { bd = d; best = i; } });
    if (best < 0) return;
    dragIdx = best;
    cornerCv.setPointerCapture(e.pointerId);
    loupe.hidden = false;
    loupe.style.left = best === 0 || best === 3 ? 'auto' : '8px';
    loupe.style.right = best === 0 || best === 3 ? '8px' : 'auto';
    drawLoupe(corners[dragIdx]);
    drawCorners();
    e.preventDefault();
  });
  cornerCv.addEventListener('pointermove', (e) => {
    if (dragIdx < 0) return;
    const p = pointerPos(e);
    corners[dragIdx] = [Math.min(cornerCv.width, Math.max(0, p[0])), Math.min(cornerCv.height, Math.max(0, p[1]))];
    drawLoupe(corners[dragIdx]);
    drawCorners();
  });
  const endDrag = () => { dragIdx = -1; loupe.hidden = true; if (work) drawCorners(); };
  cornerCv.addEventListener('pointerup', endDrag);
  cornerCv.addEventListener('pointercancel', endDrag);

  $('cornerBack').onclick = () => (cp ? showColorReview() : showStep('photoStep1'));
  $('cornerGo').onclick = async () => {
    const btn = $('cornerGo');
    btn.disabled = true;
    btn.textContent = 'Wird erkannt …';
    await tick();
    try {
      const res = CP.analyze(work.img, { quad: corners, yearHint: parseInt(pYear.value, 10) || view.y });
      if (res) { cp = res; showColorReview(); }
      else toast('Rahmen ungültig – bitte Ecken neu setzen', true);
    } catch (err) {
      console.error(err);
      toast('Erkennung fehlgeschlagen', true);
    } finally {
      btn.disabled = false;
      btn.textContent = 'Erkennen';
    }
  };
  $('photoApply').onclick = () => {
    const chosen = reviewEntries.filter((e) => e.on);
    if (!chosen.length) return;
    chosen.forEach((e) => setShift(e.date, e.type));
    persist();
    const first = dateOfKey(chosen[0].date);
    gotoMonth(first.getFullYear(), first.getMonth());
    closeSheet();
    toast(chosen.length + ' Schichten übernommen');
  };

  // ---------- Import / Export ----------
  function renderColorEditor() {
    const box = $('colorList');
    box.replaceChildren();
    SHIFTS.forEach((s) => {
      const row = document.createElement('div');
      row.className = 'crow';
      const input = document.createElement('input');
      input.type = 'color';
      input.value = shiftHex(s.name);
      input.setAttribute('aria-label', 'Farbe für ' + s.name);
      const nm = document.createElement('div');
      nm.className = 'nm';
      nm.textContent = s.name;
      const small = document.createElement('small');
      const label = () => { small.textContent = colors[s.name] ? (colors[s.name].src === 'user' ? 'Eigene Farbe' : 'Aus dem Foto') : 'Standard'; };
      label();
      nm.appendChild(small);
      const reset = document.createElement('button');
      reset.type = 'button';
      reset.className = 'reset';
      reset.textContent = 'Zurücksetzen';
      reset.disabled = !colors[s.name];
      input.addEventListener('input', () => {
        colors[s.name] = { hex: input.value.toLowerCase(), src: 'user' };
        saveColors(); applyColors(); label(); reset.disabled = false;
      });
      input.addEventListener('change', () => render());
      reset.onclick = () => {
        delete colors[s.name];
        saveColors(); applyColors(); render();
        input.value = shiftHex(s.name); label(); reset.disabled = true;
      };
      row.append(input, nm, reset);
      box.appendChild(row);
    });
  }

  function openData() {
    const n = Object.keys(data).length;
    $('dataInfo').textContent = n ? n + (n === 1 ? ' Schicht' : ' Schichten') + ' auf diesem Gerät gespeichert.' : 'Noch keine Schichten gespeichert.';
    $('appInfo').textContent = 'Schichtkalender ' + VERSION + ' · funktioniert auch ohne Internet';
    renderColorEditor();
    openSheet('data');
  }
  $('tabData').onclick = openData;

  $('btnExport').onclick = async () => {
    if (!Object.keys(data).length) { toast('Es gibt noch nichts zu exportieren', true); return; }
    const sorted = Object.fromEntries(Object.keys(data).sort().map((k) => [k, data[k]]));
    const json = JSON.stringify(sorted, null, 2);
    const file = new File([json], 'schichtplan.json', { type: 'application/json' });
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      try {
        await navigator.share({ files: [file], title: 'Schichtplan' });
        return;
      } catch (e) {
        if (e && e.name === 'AbortError') return;
      }
    }
    const url = URL.createObjectURL(file);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'schichtplan.json';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
    toast('Plan exportiert');
  };

  $('importInput').onchange = async (e) => {
    const f = e.target.files && e.target.files[0];
    e.target.value = '';
    if (!f) return;
    let parsed;
    try { parsed = sanitize(JSON.parse(await f.text())); }
    catch (err) { toast('Datei ist kein gültiges JSON', true); return; }
    const n = Object.keys(parsed.clean).length;
    if (parsed.invalid || !n) { toast('Keine gültigen Schichten in der Datei', true); return; }
    const choice = await ask(
      n + (n === 1 ? ' Schicht' : ' Schichten') + ' gefunden',
      'Wie soll der Plan importiert werden?' + (parsed.skipped ? ' (' + parsed.skipped + ' ungültige Einträge werden ignoriert.)' : ''),
      [
        { label: 'Mit bestehendem Plan zusammenführen', value: 'merge', kind: 'primary' },
        { label: 'Bestehenden Plan ersetzen', value: 'replace' },
        { label: 'Abbrechen', value: null }
      ]
    );
    if (!choice) return;
    data = choice === 'replace' ? parsed.clean : Object.assign({}, data, parsed.clean);
    persist();
    const first = Object.keys(parsed.clean).sort()[0];
    const d = dateOfKey(first);
    gotoMonth(d.getFullYear(), d.getMonth());
    closeSheet();
    toast(n + ' Schichten importiert');
  };

  $('btnClear').onclick = async () => {
    if (!Object.keys(data).length) return;
    const ok = await ask('Alle Schichten löschen?', 'Dies kann nicht rückgängig gemacht werden. Exportiere vorher ggf. eine Sicherung.', [
      { label: 'Alles löschen', value: true, kind: 'danger' },
      { label: 'Abbrechen', value: false }
    ]);
    if (!ok) return;
    data = {};
    persist();
    render();
    closeSheet();
    toast('Alle Schichten gelöscht');
  };

  // ---------- Start ----------
  buildQuickOpts();
  render();

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
      const now = new Date();
      if (keyOf(now) !== keyOf(today)) { today = now; render(); }
    }
  });

  if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
  if ('serviceWorker' in navigator) {
    const hadController = !!navigator.serviceWorker.controller;
    let reloaded = false;
    // Neue App-Version übernehmen, sobald der neue Service Worker aktiv ist
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (!hadController || reloaded || openId) return;
      reloaded = true;
      location.reload();
    });
    window.addEventListener('load', () => navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).catch(() => {}));
  }
})();
