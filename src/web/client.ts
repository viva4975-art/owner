/**
 * Kleines Browser-Skript (ohne Framework). Aufgaben:
 *
 * 1. Eingaben nie verlieren: alle Eingabeformulare (POST) werden bei jeder Eingabe im
 *    sessionStorage des Tabs gesichert und beim erneuten Öffnen / Zurück-Navigieren wiederhergestellt.
 *    sessionStorage gehört genau einem Tab → zwei Tabs stören sich nicht.
 *    Gespeichert wird zusammen mit der Datensatz-Version; nach erfolgreichem Speichern wird verworfen.
 * 2. Zurück/Vor: Seiten bleiben bfcache-fähig (kein unload-Handler, kein no-store); Erfolgs-/Fehler-
 *    meldungen werden nach dem Anzeigen aus der URL entfernt, damit „Zurück“ sie nicht erneut zeigt.
 * 3. Menüs: Dropdowns (details) schließen sich gegenseitig, Klick daneben / Esc schließt.
 * 4. Taste „/“ springt in die Suche (wie Fortytools).
 * 6. Tabellen: Klick auf die Spaltenüberschrift sortiert auf/ab (Zahl, Betrag, Datum, Text).
 * 5. Auswahllisten ab 8 Einträgen (Kunden, Objekte, Mitarbeiter …) werden zum Feld zum Reintippen (wie Fortytools): Tippen filtert
 *    die Liste (Nummer oder Name, ohne Umlaut-/Groß-Klein-Unterschied), Enter übernimmt den ersten Treffer.
 *    Die Liste selbst bleibt die echte Auswahl (Formulare, Prüfungen und Tests unverändert).
 */
export const CLIENT_JS = String.raw`
(function () {
  try{if(window.matchMedia&&matchMedia('(pointer: coarse)').matches&&document.cookie.indexOf('vd_touch=1')<0)document.cookie='vd_touch=1; path=/; max-age=31536000; SameSite=Lax'}catch(e){}
  var PREFIX = 'vd-form:';
  var MAX_AGE = 7 * 24 * 3600 * 1000;
  function store() { try { return window.sessionStorage; } catch (e) { return null; } }
  var ss = store();
  var url = new URL(location.href);

  // ---- Ungültiges Feld in einem eingeklappten Bereich (details) → aufklappen, damit es sichtbar ist ----
  document.addEventListener('invalid', function (e) {
    var d = e.target && e.target.closest ? e.target.closest('details:not([open])') : null;
    while (d) { d.open = true; d = d.parentElement ? d.parentElement.closest('details:not([open])') : null; }
  }, true);

  // ---- Meldungen aus der URL entfernen (Zurück zeigt sie nicht erneut) ----
  var hadOk = url.searchParams.has('ok');
  var hadErr = url.searchParams.has('fehler');
  if (hadOk || hadErr) {
    url.searchParams.delete('ok');
    url.searchParams.delete('fehler');
    history.replaceState(history.state, '', url.pathname + (url.search ? url.search : '') + url.hash);
  }

  // ---- Nach Absenden: bei Erfolg Entwurf verwerfen, bei Fehler behalten ----
  if (ss) {
    var pending = ss.getItem('vd-pending');
    if (pending) {
      ss.removeItem('vd-pending');
      if (hadOk) ss.removeItem(pending);
    }
  }

  // Schlüssel: data-autosave, sonst Seitenadresse + Nummer des Formulars (Neu-Formulare haben zufällige IDs in action)
  function keyOf(form) {
    var k = form.getAttribute('data-autosave');
    if (k) return PREFIX + k;
    var i = Array.prototype.indexOf.call(document.forms, form);
    return PREFIX + location.pathname + location.search + ':' + i;
  }
  function fieldsOf(form) {
    return Array.prototype.filter.call(form.elements, function (el) {
      if (!el.name || el.disabled || el.closest('[data-lines]') || el.closest('template')) return false;
      var t = (el.type || '').toLowerCase();
      return ['hidden', 'file', 'submit', 'button', 'reset', 'password'].indexOf(t) < 0;
    });
  }
  // Auswahl-Häkchen (z. B. ids = Objekt-ID) über ihren Wert zuordnen, nicht über die Position: ändert sich die Liste
  // (Objekt inaktiv, andere Sortierung), säße das Häkchen sonst auf einem anderen Datensatz (Fund 20.10.: aktive
  // Objekte wurden mit „Markierte inaktiv setzen“ versehentlich mit deaktiviert).
  function slot(el, seen) {
    if (el.type === 'checkbox' && el.value && el.value !== 'on') return 'v:' + el.value;
    return (seen[el.name] = (seen[el.name] || 0) + 1);
  }
  function serialize(form) {
    var data = { v: form.getAttribute('data-version') || '', t: Date.now(), f: [], lines: null };
    var seen = {};
    fieldsOf(form).forEach(function (el) {
      var idx = slot(el, seen);
      var val = (el.type === 'checkbox' || el.type === 'radio') ? (el.checked ? '1' : '0') : el.value;
      data.f.push([el.name, idx, val]);
    });
    var lines = form.querySelector('[data-lines]');
    if (lines) {
      data.lines = Array.prototype.map.call(lines.querySelectorAll('tbody tr'), function (tr) {
        var row = {};
        Array.prototype.forEach.call(tr.querySelectorAll('input,select,textarea'), function (el) { if (el.name) row[el.name] = el.value; });
        return row;
      });
    }
    var chips = form.querySelectorAll('[data-chips]');
    if (chips.length) {
      data.chips = {};
      Array.prototype.forEach.call(chips, function (box) {
        data.chips[box.getAttribute('data-chips')] = Array.prototype.map.call(box.querySelectorAll('.chip:not(.fixed) input[type=hidden]'), function (h) { return h.value; });
      });
    }
    return data;
  }
  function apply(form, data) {
    var seen = {};
    var toggled = [];
    var byKey = {};
    data.f.forEach(function (x) { byKey[x[0] + '#' + x[1]] = x[2]; });
    var changedSel = [];
    fieldsOf(form).forEach(function (el) {
      var idx = slot(el, seen);
      var v = byKey[el.name + '#' + idx];
      if (v === undefined) return;
      if (el.type === 'checkbox' || el.type === 'radio') {
        var on = v === '1';
        if (el.checked !== on) { el.checked = on; if (on && el.type === 'radio') toggled.push(el); }
      } else {
        if (el.tagName === 'SELECT' && el.value !== v && !el.hasAttribute('data-autosubmit')) changedSel.push(el);
        el.value = v;
      }
    });
    // Abhängige Felder folgen der wiederhergestellten Auswahl (z. B. Staatsangehörigkeit → Aufenthaltstitel)
    changedSel.forEach(function (el) { el.dispatchEvent(new Event('change', { bubbles: true })); });
    if (data.chips) Array.prototype.forEach.call(form.querySelectorAll('[data-chips]'), function (box) {
      var vals = data.chips[box.getAttribute('data-chips')];
      if (!vals) return;
      if (!box._vdAdd) { box._vdPending = vals; return; }
      Array.prototype.forEach.call(box.querySelectorAll('.chip:not(.fixed)'), function (c) { c.remove(); });
      vals.forEach(function (v) { box._vdAdd(v); });
    });
    // Umgeschaltete Auswahlknöpfe melden (blendet abhängige Felder ein/aus, z. B. Vergütungsart)
    toggled.forEach(function (r) { r.dispatchEvent(new Event('change', { bubbles: true })); });
    // aufgeklappte „abweichend“-Bereiche wiederherstellen (danach Werte darin erneut setzen)
    var revealed = Array.prototype.filter.call(form.querySelectorAll('input[data-reveal]'), function (cb) { return cb.checked; });
    revealed.forEach(function (cb) { cb.dispatchEvent(new Event('change')); });
    Array.prototype.forEach.call(form.querySelectorAll('select[data-reveal]'), function (sel) { sel.dispatchEvent(new Event('change')); });
    if (revealed.length || toggled.length) fieldsOf(form).forEach(function (el) {
      var v = byKey[el.name + '#1'];
      if (v !== undefined && el.type !== 'checkbox' && el.type !== 'radio' && !el.value) el.value = v;
    });
    if (data.lines && window.vdLines && form.querySelector('[data-lines]')) window.vdLines.set(data.lines);
    form.dispatchEvent(new Event('input', { bubbles: true }));
  }
  function banner(form, text, actions) {
    var b = document.createElement('div');
    b.className = 'restore';
    b.innerHTML = '<span></span>';
    b.firstChild.textContent = text;
    actions.forEach(function (a) {
      var btn = document.createElement('button');
      btn.type = 'button'; btn.className = 'btn sm ' + (a.cls || 'sec'); btn.textContent = a.label;
      btn.addEventListener('click', function () { a.run(); b.remove(); });
      b.appendChild(btn);
    });
    form.parentNode.insertBefore(b, form);
  }

  function setupForm(form) {
    if (!ss) return;
    var key = keyOf(form);
    var raw = ss.getItem(key);
    if (raw) {
      try {
        var data = JSON.parse(raw);
        if (Date.now() - data.t > MAX_AGE) { ss.removeItem(key); }
        else if (data.v === (form.getAttribute('data-version') || '')) {
          // still wiederherstellen (Ahmed: kein Hinweisbalken); nur bei Konflikten mit neuerem Stand fragen
          apply(form, data);
        } else if (JSON.stringify(data.f) === JSON.stringify(serialize(form).f)) {
          // gespeicherter Stand = aktueller Inhalt → nichts zu fragen (Bedientest 10.10.: falscher Hinweis nach „freigeben“)
          ss.removeItem(key);
        } else {
          banner(form, 'Es gibt nicht gespeicherte Eingaben zu einem älteren Stand dieses Datensatzes (in einem anderen Tab oder von jemand anderem geändert).', [
            { label: 'Meine Eingaben übernehmen', cls: '', run: function () { apply(form, data); } },
            { label: 'Verwerfen', run: function () { ss.removeItem(key); } },
          ]);
        }
      } catch (e) { ss.removeItem(key); }
    }
    var t = null;
    // nur sichern, wenn wirklich etwas eingegeben wurde – sonst entsteht nach Aktionen anderer Formulare
    // (Freigeben, Status) ein unnötiger „älterer Stand“-Hinweis
    var dirty = !!raw;
    function save() { if (!dirty || window.vdNoSave) return; try { ss.setItem(key, JSON.stringify(serialize(form))); } catch (e) {} }
    form.addEventListener('input', function (ev) { if (ev.isTrusted) dirty = true; clearTimeout(t); t = setTimeout(save, 250); });
    form.addEventListener('change', function (ev) { if (ev.isTrusted) dirty = true; save(); });
    form.addEventListener('submit', function () { dirty = true; save(); ss.setItem('vd-pending', key); });
    // vor dem Verlassen der Seite (auch bei Zurück über bfcache) noch einmal sichern
    window.addEventListener('pagehide', save);
  }
  // Alle Eingabeformulare sichern (nicht nur markierte): POST-Formulare mit mindestens einem Eingabefeld,
  // außer Anmeldung/Passwort und ausdrücklich ausgenommene (data-no-autosave).
  // ---- „abweichend“-Häkchen: Felder erst zeigen, wenn angehakt; versteckte Felder werden nicht gesendet ----
  Array.prototype.forEach.call(document.querySelectorAll('input[type=checkbox][data-reveal]'), function (cb) {
    var target = document.querySelector(cb.getAttribute('data-reveal'));
    if (!target) return;
    function sync() {
      target.hidden = !cb.checked;
      Array.prototype.forEach.call(target.querySelectorAll('input,select,textarea'), function (el) { el.disabled = !cb.checked; });
    }
    cb.addEventListener('change', function () { sync(); if (cb.checked) { var f = target.querySelector('input,select,textarea'); if (f) f.focus(); } });
    sync();
  });

  // Auswahl mit „andere …“: Einzelfelder nur bei diesem Wert zeigen (z. B. Zahlungsbedingung)
  Array.prototype.forEach.call(document.querySelectorAll('select[data-reveal]'), function (sel) {
    var target = document.querySelector(sel.getAttribute('data-reveal'));
    if (!target) return;
    var want = sel.getAttribute('data-reveal-value') || 'andere';
    function sync() {
      var on = sel.value === want;
      target.hidden = !on;
      Array.prototype.forEach.call(target.querySelectorAll('input,select,textarea'), function (el) { el.disabled = !on; });
    }
    sel.addEventListener('change', sync);
    sync();
  });

  Array.prototype.forEach.call(document.querySelectorAll('form'), function (f) {
    if (f.hasAttribute('data-no-autosave')) return;
    if (!f.hasAttribute('data-autosave')) {
      if ((f.getAttribute('method') || 'get').toLowerCase() !== 'post') return;
      if (f.querySelector('input[type=password]')) return;
      var editable = fieldsOf(f).filter(function (el) {
        var t = (el.type || '').toLowerCase();
        return el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || ['text', 'email', 'number', 'date', 'time', 'tel', 'url', 'month', 'datetime-local', ''].indexOf(t) >= 0;
      });
      if (!editable.length) return;
    }
    setupForm(f);
  });

  // ---- Rücksprung auf die aktuelle Seite (verstecktes Feld data-here) ----
  Array.prototype.forEach.call(document.querySelectorAll('input[data-here]'), function (i) {
    if (!i.value) i.value = location.pathname + location.search;
  });

  // ---- Sprungmarke auf zugeklapptes Element (z. B. #kat-Raumbuch, #hochladen) → aufklappen ----
  function openHash() {
    var id = decodeURIComponent(location.hash.slice(1));
    var t = id && document.getElementById(id);
    for (var el = t; el; el = el.parentElement) if (el.tagName === 'DETAILS') el.open = true;
    // Eingabemaske direkt bereit: erstes Feld fokussieren (z. B. Aktionen → Abwesenheit erfassen)
    if (t && /^(erfassen|austritt|wiedereintritt|neu)$/.test(id)) {
      var f = t.querySelector('input:not([type=hidden]):not([type=checkbox]),select,textarea');
      if (f) setTimeout(function () { try { f.focus({ preventScroll: true }); } catch (x) {} }, 50);
    }
  }
  openHash();
  window.addEventListener('hashchange', openHash);
  // Menüeintrag mit Sprungmarke (z. B. „Dokument erstellen ▾“): Ziel aufklappen, Menü schließen – auch beim zweiten Klick
  document.addEventListener('click', function (e) {
    var a = e.target && e.target.closest && e.target.closest('a[href^="#"]');
    if (!a || a.getAttribute('href').length < 2) return;
    var dd = a.closest('details.dd'); if (dd) dd.open = false;
    setTimeout(function () { openHash(); var t = document.getElementById(decodeURIComponent(location.hash.slice(1))); if (t && t.scrollIntoView) t.scrollIntoView({ block: 'start' }); }, 0);
  });

  // ---- „Speichern & zurück“ (Ahmed 22.10.): neben dem einen Speichern-Knopf im Formularfuß; Ziel = Zurück-Knopf oben.
  // Der Server leitet nach erfolgreichem Speichern dorthin weiter (?_zurueck=…), bei Fehlern bleibt das Formular offen.
  (function () {
    var backA = document.querySelector('.crumbs a.crumb-back');
    if (!backA || window.frameElement) return;
    var backTo = backA.getAttribute('href');
    if (!backTo || backTo.charAt(0) !== '/') return;
    // zuletzt gesehene Fassung der Liste (Filter, Seite) – wie der Knopf „‹ Zurück zu …“
    if (backTo.indexOf('?') < 0) {
      try {
        var last = sessionStorage.getItem('vd_ls:' + backTo);
        if (last && last.indexOf(backTo + '?') === 0) backTo = last;
      } catch (e) {}
    }
    // Nur Eingabeseiten (…/neu, …/bearbeiten, Editor /x/<id>) – nicht Übersichten mit kleinen Unterformularen
    var pth = location.pathname.replace(/\/+$/, '');
    var editor = /\/(neu|bearbeiten)(\/|$)/.test(pth) ||
      (/\/[0-9a-f-]{36}$/.test(pth) && !/^\/(kunden|objekte|personal|lieferanten|nachunternehmer)\/[0-9a-f-]{36}$/.test(pth));
    if (!editor) return;
    Array.prototype.forEach.call(document.querySelectorAll('form'), function (f) {
      if ((f.getAttribute('method') || '').toLowerCase() !== 'post' || f.hasAttribute('data-noback')) return;
      if (f.closest('table, .info-col, .side-col, aside, details, .drop')) return;
      var feet = f.querySelectorAll('.formfoot, .form-foot, .actions');
      var foot = feet[feet.length - 1];
      if (!foot || foot.querySelector('.save-back')) return;
      var subs = Array.prototype.filter.call(foot.querySelectorAll('button, input[type=submit]'), function (b) {
        var t = (b.getAttribute('type') || 'submit').toLowerCase();
        return t === 'submit' && !b.name && !b.hasAttribute('formaction') && !/(^| )(ghost|sec|danger)( |$)/.test(b.className);
      });
      if (subs.length !== 1) return;
      var b = subs[0];
      var label = (b.textContent || '').trim();
      if (!/(speichern|anlegen)$/i.test(label) && label !== 'Übernehmen') return;
      var act = f.getAttribute('action') || (location.pathname + location.search);
      var nb = document.createElement('button');
      nb.type = 'submit';
      nb.className = 'btn sec save-back';
      nb.textContent = /speichern$/i.test(label) ? 'Speichern & zurück' : label + ' & zurück';
      nb.setAttribute('formaction', act + (act.indexOf('?') < 0 ? '?' : '&') + '_zurueck=' + encodeURIComponent(backTo));
      b.parentNode.insertBefore(nb, b.nextSibling);
      // einheitlich: „Abbrechen“ ganz rechts im Fuß (geht ohne Speichern zur Liste zurück), falls nicht schon da
      var hasBack = Array.prototype.some.call(foot.querySelectorAll('a'), function (a) { return /abbrechen|zurück/i.test(a.textContent || ''); });
      if (!hasBack) {
        var ca = document.createElement('a');
        ca.className = 'btn ghost cancel-back';
        ca.href = backTo;
        ca.textContent = 'Abbrechen';
        foot.appendChild(ca);
      }
    });
  })();

  // ---- Beträge/Mengen: Zahlentastatur am Handy
  Array.prototype.forEach.call(document.querySelectorAll('input:not([type]),input[type=text]'), function (el) {
    if (el.hasAttribute('inputmode') || !el.name) return;
    if (/(^|_)(price|preis|amount|betrag|qty|quantity|menge|net|netto|gross|brutto|rate|satz|unit_price|cents)(_|$)|_cents$|_net$/i.test(el.name)) el.setAttribute('inputmode', 'decimal');
  });

  // ---- Handy: zu breite Listen-Tabellen werden Karten (Beschriftung je Wert aus dem Tabellenkopf) – Prüfdurchgang 02.12.
  (function () {
    if (!window.matchMedia || !window.matchMedia('(max-width:640px)').matches) return;
    if (document.body.classList.contains('appmode')) return;
    Array.prototype.forEach.call(document.querySelectorAll('main .tbl > table'), function (t) {
      var box = t.parentElement;
      if (box.classList.contains('stack-m') || t.classList.contains('keep') || t.classList.contains('lines')) return;
      if (t.querySelector('tbody input:not([type=checkbox]):not([type=hidden]), tbody select, tbody textarea')) return;
      if (t.scrollWidth <= box.clientWidth + 4) return;
      var heads = Array.prototype.map.call(t.querySelectorAll('thead th'), function (th) { return (th.textContent || '').trim(); });
      if (!heads.length || heads.length > 9) return;
      Array.prototype.forEach.call(t.querySelectorAll('tbody tr'), function (tr) {
        var i = 0;
        Array.prototype.forEach.call(tr.children, function (td) {
          var h = heads[i] || ''; i += td.colSpan || 1;
          if (h && i > 1 && td.colSpan < 2 && !td.hasAttribute('data-l') && !td.hasAttribute('data-label')) td.setAttribute('data-l', h);
        });
      });
      box.classList.add('stack-m');
    });
  })();

  // Reiter am Handy: den aktiven Reiter in den sichtbaren Bereich holen
  Array.prototype.forEach.call(document.querySelectorAll('main .tabs'), function (t) {
    var on = t.querySelector('a.on, a[aria-current]');
    if (on && t.scrollWidth > t.clientWidth + 4) t.scrollLeft = Math.max(0, on.offsetLeft - t.offsetLeft - 24);
  });
  // ---- Zu breite Tabellen bekommen eine eigene Scroll-Hülle (sonst zoomt das Handy die ganze Seite heraus) ----
  (function () {
    function scrolls(el) {
      for (var q = el.parentElement; q && q !== document.body; q = q.parentElement) {
        var ox = getComputedStyle(q).overflowX;
        if (ox === 'auto' || ox === 'scroll' || ox === 'hidden') return true;
      }
      return false;
    }
    function fix(root) {
      Array.prototype.forEach.call((root || document).querySelectorAll('table'), function (t) {
        var p = t.parentElement;
        if (!p || t.closest('.pdfv,.print-only') || !t.offsetWidth || scrolls(t)) return;
        var vw = Math.min(window.innerWidth, (window.screen && screen.width) || window.innerWidth);
        if (t.offsetWidth <= p.clientWidth + 2 && t.getBoundingClientRect().right <= vw + 2) return;
        var w = document.createElement('div');
        w.className = 'tbl-scroll';
        w.style.cssText = 'overflow-x:auto;max-width:100%;-webkit-overflow-scrolling:touch';
        p.insertBefore(w, t);
        w.appendChild(t);
      });
    }
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', function () { fix(); });
    else fix();
    document.addEventListener('toggle', function (e) { if (e.target && e.target.open) fix(e.target); }, true);
  })();

  // ---- Handy: kurzer Platzhalter im Suchfeld (langer Text wurde abgeschnitten) ----
  try {
    if (window.matchMedia('(max-width:640px)').matches)
      document.querySelectorAll('input[data-short]').forEach(function (el) {
        el.setAttribute('placeholder', el.getAttribute('data-short') || '');
      });
  } catch (e) {}
  // ---- Auswahl mit data-autosubmit schickt das Formular sofort ab (z. B. Monatsauswahl) ----
  document.addEventListener('change', function (e) {
    var el = e.target;
    if (el && el.matches && el.matches('select[data-autosubmit]') && el.form) el.form.submit();
  });
  // ---- Filterzeilen einheitlich (Ahmed 08.11.): Auswahl filtert sofort, Suche mit Enter, „Filter zurücksetzen“ ----
  // Gilt für GET-Formulare mit einem Knopf „Filtern/Anzeigen/Aktualisieren/Suchen“ (keine Export-Formulare).
  // Mit Datumsfeldern bleibt der Knopf sichtbar (sonst würde schon beim ersten Datum neu geladen).
  var FILTER_BTN = /^(Filtern|Anzeigen|Aktualisieren|Suchen|Filter anwenden)$/;
  Array.prototype.forEach.call(document.querySelectorAll('form'), function (f) {
    if ((f.getAttribute('method') || 'get').toLowerCase() !== 'get' || f.target || f.hasAttribute('data-export')) return;
    if (/\.(pdf|csv|xlsx)$/.test(f.getAttribute('action') || '') || f.querySelector('[name=pdf],[name=format],[name=export],#q')) return;
    var btns = Array.prototype.filter.call(f.querySelectorAll('button:not([type=button]),input[type=submit]'), function (b) {
      return FILTER_BTN.test((b.textContent || b.value || '').trim());
    });
    var isFilter = btns.length > 0 || f.classList.contains('ls-bar');
    if (!isFilter || f.hasAttribute('data-noauto')) return;
    var hasDate = !!f.querySelector('input[type=date],input[type=datetime-local],input[type=time]');
    f.addEventListener('change', function (e) {
      var t = e.target;
      if (!t || !t.matches || t.form !== f && !f.contains(t)) return;
      if (t.matches('input[type=text],input[type=search],input:not([type]),input[type=number],input[type=date],input[type=datetime-local],input[type=time],textarea')) return;
      if (t.hasAttribute('onchange') || t.hasAttribute('data-autosubmit') || t.hasAttribute('data-noauto')) return;
      if (t.type === 'month' && hasDate) return;
      f.submit();
    });
    // Auswahl-Chips (mehrere Objekte): × entfernt und filtert sofort neu
    f.addEventListener('click', function (e) {
      if (e.target && e.target.closest && e.target.closest('[data-multi] .chip button')) setTimeout(function () { f.submit(); }, 0);
    });
    if (!hasDate) btns.forEach(function (b) { b.classList.add('vh'); b.setAttribute('tabindex', '-1'); });
    // „Filter zurücksetzen“: nur sichtbare Filterfelder leeren, versteckte (Reiter, Ansicht) bleiben
    var txt = (f.textContent || '') + ((f.parentElement && f.parentElement.textContent) || '');
    if (/zurücksetzen/i.test(txt)) return;
    var sp = new URLSearchParams(location.search), keep = new URLSearchParams(), active = false;
    var hidden = {};
    Array.prototype.forEach.call(f.querySelectorAll('input[type=hidden][name]'), function (h) { hidden[h.name] = 1; });
    sp.forEach(function (v, k) {
      if (k === 'seite' || k === 'sort' || k === 'dir') return;
      if (hidden[k]) { keep.append(k, v); return; }
      var el = f.querySelector('[name="' + k.replace(/"/g, '') + '"]');
      if (el && v !== '' && !(el.tagName === 'SELECT' && el.options.length && el.options[0].value === v)) active = true;
    });
    if (!active) return;
    var a = document.createElement('a');
    a.className = 'btn ghost sm filter-reset';
    a.textContent = 'Filter zurücksetzen';
    var ks = keep.toString();
    a.href = (f.getAttribute('action') || location.pathname) + (ks ? '?' + ks : '');
    f.appendChild(a);
  });
  // ---- Pflichtfelder einheitlich mit * (Ahmed 08.11.) ----
  function reqMark(el) {
    if (el.type === 'hidden' || el.type === 'radio' || el.closest('[hidden]')) return;
    var lab = (el.id && document.querySelector('label[for="' + el.id.replace(/"/g, '') + '"]')) || el.closest('label');
    if (!lab || lab.querySelector('.req') || /\*\s*$/.test(lab.textContent || '')) return;
    if (lab.contains(el) && el.type !== 'checkbox') return; // Feld in der Beschriftung (Tabellen-Kopf o. ä.)
    var m = document.createElement('span'); m.className = 'req'; m.setAttribute('aria-hidden', 'true'); m.textContent = ' *';
    lab.appendChild(m);
  }
  Array.prototype.forEach.call(document.querySelectorAll('input[required],select[required],textarea[required]'), reqMark);

  // ---- Warnung bei ungespeicherten Änderungen (Ahmed 08.11.) ----
  // Nur echte Eingaben in Formularen, die speichern (POST); nicht Filter, nicht Auswahl-Häkchen in Listen, nicht beim Speichern.
  var dirty = false, leaving = false;
  function editable(t) {
    var f = t && t.form;
    if (!f || (f.getAttribute('method') || 'get').toLowerCase() !== 'post' || f.hasAttribute('data-nodirty')) return false;
    if (t.type === 'hidden' || t.type === 'file' || t.type === 'submit' || t.type === 'button') return false;
    if ((t.type === 'checkbox' || t.type === 'radio') && (t.closest('table,.bs-sel,.tx-row,.chips') || /^(ids|sel|tx|id)$/.test(t.name || ''))) return false;
    if (!t.name) return false;
    return true;
  }
  ['input', 'change'].forEach(function (ev) {
    document.addEventListener(ev, function (e) { if (e.isTrusted && editable(e.target)) dirty = true; }, true);
  });
  document.addEventListener('submit', function () { leaving = true; dirty = false; }, true);
  var nativeSubmit = HTMLFormElement.prototype.submit;
  HTMLFormElement.prototype.submit = function () { leaving = true; return nativeSubmit.call(this); };
  window.addEventListener('pageshow', function () { leaving = false; dirty = false; });
  window.vdDirty = function () { return dirty && !leaving; };
  window.addEventListener('beforeunload', function (e) {
    if (!dirty || leaving) return;
    e.preventDefault();
    e.returnValue = '';
    return '';
  });
  // ---- Rückfrage per data-confirm (Knopf oder Link) ----
  // Capture-Phase: vor allen anderen Klick-Behandlungen; abgebrochen = kein Absenden.
  document.addEventListener('click', function (e) {
    var el = e.target && e.target.closest ? e.target.closest('[data-confirm]') : null;
    if (!el) return;
    if (!window.confirm(el.getAttribute('data-confirm'))) { e.preventDefault(); e.stopImmediatePropagation(); }
  }, true);

  // ---- Doppelklick-Schutz: Formular nur einmal absenden ----
  // Bubble-Phase: läuft nach den Prüfungen des Formulars (z. B. confirm(), Unterschrift fehlt) –
  // ein abgebrochenes Absenden sperrt das Formular nicht.
  document.addEventListener('submit', function (e) {
    var f = e.target;
    if (e.defaultPrevented) return;
    if (f.dataset.sent === '1') { e.preventDefault(); return; }
    if (f.method && f.method.toLowerCase() === 'post') {
      f.dataset.sent = '1';
      // data-resubmit: Formular öffnet PDF/Download, Seite bleibt stehen → nur kurz sperren
      setTimeout(function () { f.dataset.sent = ''; }, f.hasAttribute('data-resubmit') ? 1500 : 8000);
    }
  });
  // Beim Zurückkommen aus dem bfcache Formulare wieder freigeben
  window.addEventListener('pageshow', function (e) {
    if (e.persisted) Array.prototype.forEach.call(document.forms, function (f) { f.dataset.sent = ''; });
  });
  // Auswertungen und Startseite nie aus dem Zwischenspeicher zeigen (Ahmed 23.10.: gelöschte Bestellung stand nach
  // „Zurück“ noch in der Nachkalkulation) – beim Zurückkommen neu laden
  window.addEventListener('pageshow', function (e) {
    var p = location.pathname;
    if (e.persisted && (p === '/' || p.indexOf('/auswertungen') === 0)) location.reload();
  });

  // ---- Auswahlfelder zum Reintippen (wie Fortytools): ins Feld klicken, tippen, Liste filtert sich ----
  // Das echte <select> bleibt im Formular (Absenden, Pflichtfeld-Prüfung, Tests); darüber liegt ein Knopf mit Liste.
  function norm(x) {
    return String(x || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/ß/g, 'ss');
  }
  var openBox = null;
  function closeOpen() { if (openBox) { openBox.close(); openBox = null; } }
  // beim Scrollen/Größe ändern mitwandern (nicht beim Scrollen in der Liste selbst)
  window.addEventListener('scroll', function (e) { if (openBox && openBox.place && !(e.target && e.target.closest && e.target.closest('.cbx-pop'))) openBox.place(); }, true);
  window.addEventListener('resize', function () { if (openBox && openBox.place) openBox.place(); });
  document.addEventListener('mousedown', function (e) { if (openBox && !openBox.wrap.contains(e.target)) closeOpen(); });
  /*
   * Kleine Auswahllisten als Knöpfe (Ahmed 10.12.: „möglichst vieles mit solchen Knöpfen“): in Eingabeformularen (POST)
   * werden Listen mit 2–5 kurzen Einträgen zu einer Knopfgruppe. Das echte Feld bleibt (unsichtbar) und bekommt den Wert –
   * Formulare, Pflichtfeld-Prüfung und abhängige Felder (change) bleiben gleich. Ausnehmen mit data-nochips.
   */
  function chipSel(sel) {
    if (sel.dataset.chips || sel.multiple || sel.size > 1 || sel.closest('template,table,[data-nochips]') || sel.hasAttribute('data-nochips') || sel.hasAttribute('data-combo')) return;
    var f = sel.form;
    if (!f || (f.getAttribute('method') || '').toLowerCase() !== 'post') return;
    if (sel.querySelector('optgroup')) return;
    var opts = Array.prototype.filter.call(sel.options, function (o) { return o.value !== '' || !/^\s*[–-]/.test(o.text); });
    if (opts.length < 2 || opts.length > 5) return;
    var total = 0;
    for (var i = 0; i < opts.length; i++) { var t = opts[i].text.trim(); if (t.length > 24) return; total += t.length; }
    if (total > 80) return;
    sel.dataset.chips = '1';
    var box = document.createElement('div');
    box.className = 'chipsel';
    box.setAttribute('role', 'radiogroup');
    var lab = sel.id && document.querySelector('label[for="' + sel.id + '"]');
    if (lab) box.setAttribute('aria-label', lab.textContent.trim());
    var btns = opts.map(function (o) {
      var b = document.createElement('button');
      b.type = 'button';
      b.className = 'chip-b';
      b.textContent = o.text.trim();
      b.setAttribute('role', 'radio');
      b.addEventListener('click', function () {
        if (sel.options[sel.selectedIndex] === o) return;
        o.selected = true;
        sel.dispatchEvent(new Event('input', { bubbles: true }));
        sel.dispatchEvent(new Event('change', { bubbles: true }));
        sync();
      });
      box.appendChild(b);
      return b;
    });
    function sync() {
      var cur = sel.selectedIndex >= 0 ? sel.options[sel.selectedIndex] : null;
      btns.forEach(function (b, i) {
        var on = !!cur && cur === opts[i];
        b.setAttribute('aria-checked', on ? 'true' : 'false');
        b.classList.toggle('on', on);
        b.disabled = sel.disabled || opts[i].disabled;
      });
    }
    sel.addEventListener('change', sync);
    sel._chipSync = sync;
    // blendet ein Skript die Auswahl ein/aus, gilt das auch für die Knöpfe (Audit 25.12.: „Post“ war ohne Auswahl sichtbar)
    box.hidden = sel.hidden;
    if (window.MutationObserver) new MutationObserver(function () { box.hidden = sel.hidden; }).observe(sel, { attributes: true, attributeFilter: ['hidden'] });
    sel.classList.add('chipsel-native');
    sel.tabIndex = -1;
    sel.parentNode.insertBefore(box, sel.nextSibling);
    sync();
  }
  function chipsAll(root) { Array.prototype.forEach.call((root || document).querySelectorAll('select'), chipSel); }
  chipsAll();
  window.addEventListener('pageshow', function () { Array.prototype.forEach.call(document.querySelectorAll('select[data-chips]'), function (s) { if (s._chipSync) s._chipSync(); }); });
  setTimeout(function () { Array.prototype.forEach.call(document.querySelectorAll('select[data-chips]'), function (s) { if (s._chipSync) s._chipSync(); }); }, 0);

  function combo(sel) {
    if (sel.dataset.chips) return;
    if (sel.multiple || sel.dataset.combo === 'done' || sel.hasAttribute('data-nosearch') || sel.closest('[data-nosearch]') || sel.closest('template')) return;
    if (sel.options.length < 8 && !sel.hasAttribute('data-combo')) return;
    sel.dataset.combo = 'done';
    var wrap = document.createElement('div');
    wrap.className = 'cbx';
    if (sel.style.width) wrap.style.width = sel.style.width;
    if (sel.style.maxWidth) wrap.style.maxWidth = sel.style.maxWidth;
    sel.parentNode.insertBefore(wrap, sel);
    var btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'cbx-btn';
    btn.setAttribute('aria-haspopup', 'listbox');
    if (sel.id) { var lab = document.querySelector('label[for="' + sel.id + '"]'); if (lab) btn.setAttribute('aria-label', lab.textContent.trim()); }
    wrap.appendChild(btn);
    wrap.appendChild(sel);
    sel.classList.add('cbx-native');
    sel.tabIndex = -1;
    var pop = null, input, list, rows = [], active = -1;
    function label() {
      var o = sel.options[sel.selectedIndex];
      var g = o && o.parentNode && o.parentNode.tagName === 'OPTGROUP' && o.parentNode.hasAttribute('data-cust') ? o.parentNode : null;
      btn.textContent = o ? o.textContent.trim() + (g ? ' – ' + g.label : '') : '';
      btn.title = btn.textContent; // lange Einträge werden mit … gekürzt – voller Text beim Darüberfahren
      btn.classList.toggle('ph', !o || o.value === '');
      btn.disabled = sel.disabled;
    }
    function build() {
      pop = document.createElement('div');
      pop.className = 'cbx-pop';
      input = document.createElement('input');
      input.type = 'search'; input.autocomplete = 'off'; input.className = 'cbx-q';
      input.placeholder = 'Suchen …';
      list = document.createElement('div');
      list.className = 'cbx-list'; list.setAttribute('role', 'listbox');
      pop.appendChild(input); pop.appendChild(list);
      wrap.appendChild(pop);
      input.addEventListener('input', render);
      input.addEventListener('keydown', key);
      list.addEventListener('mousedown', function (e) {
        var r = e.target.closest('.cbx-opt'); if (!r) return;
        e.preventDefault(); pick(rows[Number(r.dataset.i)].o);
      });
    }
    function render() {
      var words = norm(input.value).split(/\s+/).filter(Boolean);
      list.innerHTML = ''; rows = []; active = -1;
      var lastGroup = null;
      Array.prototype.forEach.call(sel.options, function (o) {
        var g = o.parentNode.tagName === 'OPTGROUP' ? o.parentNode : null;
        var text = norm(o.textContent + ' ' + (g ? g.label : '') + ' ' + o.value);
        if (words.length && (o.value === '' || !words.every(function (w) { return text.indexOf(w) >= 0; }))) return;
        if (g && g !== lastGroup) {
          var h = document.createElement('div'); h.className = 'cbx-grp'; h.textContent = g.label; list.appendChild(h);
        }
        lastGroup = g;
        var d = document.createElement('div');
        d.className = 'cbx-opt' + (g ? ' in' : '') + (o.value === sel.value ? ' sel' : '') + (o.disabled ? ' dis' : '');
        d.setAttribute('role', 'option');
        d.dataset.i = String(rows.length);
        d.textContent = o.textContent.replace(/^\s*↳\s*/, '').trim();
        list.appendChild(d);
        rows.push({ o: o, el: d });
        if (o.value === sel.value && active < 0) active = rows.length - 1;
      });
      if (words.length) active = rows.findIndex(function (r) { return !r.o.disabled; });
      if (!rows.length) { var n = document.createElement('div'); n.className = 'cbx-none'; n.textContent = 'Keine Treffer'; list.appendChild(n); }
      mark();
    }
    function mark() {
      rows.forEach(function (r, i) { r.el.classList.toggle('act', i === active); });
      if (rows[active]) rows[active].el.scrollIntoView({ block: 'nearest' });
    }
    function key(e) {
      if (e.key === 'ArrowDown') { e.preventDefault(); active = Math.min(rows.length - 1, active + 1); mark(); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); active = Math.max(0, active - 1); mark(); }
      else if (e.key === 'Enter') { e.preventDefault(); if (rows[active]) pick(rows[active].o); }
      else if (e.key === 'Escape') { e.preventDefault(); close(); btn.focus(); }
      else if (e.key === 'Tab') { close(); }
    }
    function pick(o) {
      if (o.disabled) return;
      var changed = sel.value !== o.value;
      sel.value = o.value;
      label(); close(); btn.focus();
      if (changed) {
        sel.dispatchEvent(new Event('input', { bubbles: true }));
        sel.dispatchEvent(new Event('change', { bubbles: true }));
      }
    }
    function open(initial) {
      if (sel.disabled) return;
      closeOpen();
      if (!pop) build();
      pop.hidden = false; wrap.classList.add('open');
      input.value = initial || '';
      render();
      // Liste öffnet immer nach unten (Ahmed 23.10.: „mal so, mal so“): fehlt unten Platz, rückt die Seite nach oben;
      // nur ganz unten auf der Seite (kein Scrollen mehr möglich) klappt sie nach oben auf.
      var r0 = wrap.getBoundingClientRect(), need = 380 - (window.innerHeight - r0.bottom);
      if (need > 0) {
        var room = document.documentElement.scrollHeight - window.innerHeight - window.scrollY;
        window.scrollBy(0, Math.max(0, Math.min(need, room, r0.top - 140)));
      }
      place();
      input.focus({ preventScroll: true });
      openBox = { wrap: wrap, close: close, place: place };
    }
    // Liste „schwebt“ über allem (position:fixed) – sonst schneiden Tabellen mit Scrollbereich sie ab (Ahmed 15.10.)
    function place() {
      var r = wrap.getBoundingClientRect(), below = window.innerHeight - r.bottom - 12, above = r.top - 12;
      var up = below < 200 && above > below + 100;
      pop.classList.toggle('cbx-up', up);
      pop.style.position = 'fixed';
      pop.style.left = Math.max(8, Math.min(r.left, window.innerWidth - Math.max(r.width, 260) - 8)) + 'px';
      pop.style.width = Math.max(r.width, 260) + 'px';
      pop.style.right = 'auto';
      if (up) { pop.style.top = 'auto'; pop.style.bottom = (window.innerHeight - r.top + 4) + 'px'; }
      else { pop.style.bottom = 'auto'; pop.style.top = (r.bottom + 4) + 'px'; }
      list.style.maxHeight = Math.max(140, Math.min(320, (up ? above : below) - 64)) + 'px';
    }
    function close() { if (pop) pop.hidden = true; wrap.classList.remove('open'); if (openBox && openBox.wrap === wrap) openBox = null; }
    btn.addEventListener('click', function () { if (pop && !pop.hidden) close(); else open(''); });
    btn.addEventListener('keydown', function (e) {
      if (e.key === 'ArrowDown' || e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(''); }
      else if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) { e.preventDefault(); open(e.key); }
    });
    sel.addEventListener('change', label);
    sel.addEventListener('invalid', function () { wrap.classList.add('bad'); });
    sel._cbLabel = label;
    label();
  }
  function comboAll(root) { Array.prototype.forEach.call((root || document).querySelectorAll('select'), combo); }
  // ---- Monatsauswahl wie Fortytools (Ahmed 08.10.): statt Monatsfeld zwei Listen „Monat“ + „Jahr“ ----
  // Das echte Feld (name, Wert JJJJ-MM) bleibt und wird nur versteckt; onchange-Formulare lösen weiter aus.
  var MONATE = ['Januar','Februar','März','April','Mai','Juni','Juli','August','September','Oktober','November','Dezember'];
  function monthPick(inp) {
    if (inp.dataset.mp === 'done') return;
    inp.dataset.mp = 'done';
    var now = new Date();
    var cur = inp.value || '';
    var y0 = Number((inp.min || '').slice(0, 4)) || Math.min(now.getFullYear() - 6, Number(cur.slice(0, 4)) || 9999);
    var y1 = Number((inp.max || '').slice(0, 4)) || Math.max(now.getFullYear() + 2, Number(cur.slice(0, 4)) || 0);
    var box = document.createElement('span');
    box.className = 'mpick';
    var m = document.createElement('select');
    var y = document.createElement('select');
    [m, y].forEach(function (s) { s.setAttribute('data-nosearch', '1'); s.className = 'mpick-s'; });
    m.setAttribute('aria-label', 'Monat');
    y.setAttribute('aria-label', 'Jahr');
    if (!inp.required) { m.add(new Option('–', '')); y.add(new Option('–', '')); }
    var MN = ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember'];
    for (var i = 1; i <= 12; i++) m.add(new Option(MN[i - 1], (i < 10 ? '0' : '') + i));
    for (var j = y1; j >= y0; j--) y.add(new Option(String(j), String(j)));
    m.title = 'Monat';
    function fromInput() { var v = inp.value || ''; m.value = v ? v.slice(5, 7) : ''; y.value = v ? v.slice(0, 4) : ''; }
    function toInput() {
      var v = m.value && y.value ? y.value + '-' + m.value : '';
      if (!v && (m.value || y.value)) { if (!y.value) y.value = String(now.getFullYear()); if (!m.value) m.value = '01'; v = y.value + '-' + m.value; }
      if (inp.value === v) return;
      inp.value = v;
      inp.dispatchEvent(new Event('input', { bubbles: true }));
      inp.dispatchEvent(new Event('change', { bubbles: true }));
    }
    m.addEventListener('change', toInput);
    y.addEventListener('change', toInput);
    box.appendChild(m); box.appendChild(y);
    inp.parentNode.insertBefore(box, inp.nextSibling);
    inp.type = 'hidden';
    inp._mpSync = fromInput;
    fromInput();
  }
  function monthAll(root) { Array.prototype.forEach.call((root || document).querySelectorAll('input[type=month]'), monthPick); }
  monthAll();
  // Datei-Felder (Ahmed 09.10.: „Choose File“-Knopf überall anders): eigenes Ablagefeld auf Deutsch mit Symbol,
  // Dateiname(n) und Ziehen & Ablegen. Das echte Feld liegt unsichtbar darüber (Formulare, Pflichtfeld-Prüfung bleiben).
  function filePick(inp) {
    if (inp.dataset.fp || inp.hidden || inp.closest('.drop-zone,[data-uploader],label') || getComputedStyle(inp).display === 'none') return;
    inp.dataset.fp = '1';
    var box = document.createElement('label');
    box.className = 'fpick';
    var multi = inp.multiple;
    var acc = (inp.getAttribute('accept') || '').split(',').map(function (x) { return x.trim().replace(/^\./, '').toUpperCase(); })
      .filter(function (x) { return x && x.indexOf('/') < 0; });
    var accTxt = acc.length ? acc.slice(0, 5).join(', ') : '';
    box.innerHTML = '<span class="fp-ic"><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" y1="3" x2="12" y2="15"/></svg></span>' +
      '<span class="fp-t"><b>' + (multi ? 'Dateien auswählen' : 'Datei auswählen') + '</b><span class="fp-s">oder hierher ziehen' + (accTxt ? ' · ' + accTxt : '') + '</span></span>' +
      '<span class="fp-x" hidden title="Auswahl entfernen">×</span>';
    inp.parentNode.insertBefore(box, inp);
    box.appendChild(inp);
    var t = box.querySelector('.fp-t b'), sub = box.querySelector('.fp-s'), x = box.querySelector('.fp-x');
    var empty = t.textContent, emptySub = sub.textContent;
    function show() {
      var f = inp.files || [];
      if (!f.length) { t.textContent = empty; sub.textContent = emptySub; box.classList.remove('has'); x.hidden = true; return; }
      t.textContent = f.length === 1 ? f[0].name : f.length + ' Dateien';
      var kb = 0; for (var i = 0; i < f.length; i++) kb += f[i].size / 1024;
      sub.textContent = (kb > 1024 ? (kb / 1024).toFixed(1).replace('.', ',') + ' MB' : Math.max(1, Math.round(kb)) + ' KB') + ' · zum Ändern antippen';
      box.classList.add('has'); x.hidden = false;
    }
    inp.addEventListener('change', show);
    x.addEventListener('click', function (e) { e.preventDefault(); e.stopPropagation(); inp.value = ''; show(); });
    ['dragenter', 'dragover'].forEach(function (ev) { box.addEventListener(ev, function () { box.classList.add('over'); }); });
    ['dragleave', 'drop'].forEach(function (ev) { box.addEventListener(ev, function () { box.classList.remove('over'); }); });
    show();
  }
  function fileAll(root) { Array.prototype.forEach.call((root || document).querySelectorAll('input[type=file]'), filePick); }
  // ---- Beschriftungen mit Feldern verknüpfen (Bildschirmleser, Klick auf die Beschriftung setzt den Cursor) ----
  // 1) <label> ohne for direkt vor dem Feld im selben Block → for/id; 2) Feld in einer Tabelle ohne eigene Beschriftung →
  // aria-label aus der Spaltenüberschrift; 3) sonst Text des umgebenden Blocks.
  var lblN = 0;
  function labelFix(el) {
    if (el.type === 'hidden' || el.getAttribute('aria-label') || el.closest('label')) return;
    if (el.id && document.querySelector('label[for="' + CSS.escape(el.id) + '"]')) return;
    var p = el.parentElement;
    var lab = p && Array.prototype.find.call(p.children, function (c) { return c.tagName === 'LABEL' && !c.htmlFor; });
    if (lab && lab.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING) {
      if (!el.id) el.id = 'fld' + (++lblN);
      lab.htmlFor = el.id;
      return;
    }
    var td = el.closest('td');
    var table = td && td.closest('table');
    if (td && table) {
      var idx = Array.prototype.indexOf.call(td.parentElement.children, td);
      var row = table.tHead && table.tHead.rows[table.tHead.rows.length - 1];
      var th = row && row.cells[idx];
      var t = th && (th.innerText || th.textContent || '').trim();
      if (t) { el.setAttribute('aria-label', t); return; }
    }
    if (el.getAttribute('placeholder') || el.getAttribute('title')) return;
    var box = el.closest('div,p,td');
    var txt = box ? (box.innerText || '').replace(/\s+/g, ' ').trim().slice(0, 60) : '';
    if (txt) el.setAttribute('aria-label', txt);
  }
  Array.prototype.forEach.call(document.querySelectorAll('input,select,textarea'), labelFix);
  fileAll();
  window.addEventListener('pageshow', function () { Array.prototype.forEach.call(document.querySelectorAll('input[data-fp]'), function (i) { i.dispatchEvent(new Event('change')); }); });
  window.addEventListener('pageshow', function () { Array.prototype.forEach.call(document.querySelectorAll('input[data-mp=done]'), function (i) { if (i._mpSync) i._mpSync(); }); });
  setTimeout(function () { Array.prototype.forEach.call(document.querySelectorAll('input[data-mp=done]'), function (i) { if (i._mpSync) i._mpSync(); }); }, 0);
  comboAll();
  // nur Anzeige auffrischen (z. B. Zurück-Taste) – kein change-Ereignis, sonst lösen onchange-Formulare neu aus
  window.addEventListener('pageshow', function () { Array.prototype.forEach.call(document.querySelectorAll('select.cbx-native'), function (s) { if (s._cbLabel) s._cbLabel(); }); });
  // nachträglich eingefügte Auswahlfelder (z. B. „Weiteren Mitarbeiter hinzufügen“)
  new MutationObserver(function (ms) {
    ms.forEach(function (m) { m.addedNodes.forEach(function (n) { if (n.nodeType === 1) { if (n.tagName === 'SELECT') { chipSel(n); combo(n); } else { monthAll(n); chipsAll(n); comboAll(n); } } }); });
  }).observe(document.body, { childList: true, subtree: true });

  // ---- Tabellen sortieren: Klick auf die Spaltenüberschrift (auf/ab), wie Fortytools (Ahmed 07.10.) ----
  // Gilt für alle Listen mit Kopfzeile; Summenzeilen bleiben unten. Exporte (Links mit data-export und alle CSV-Links) bekommen die
  // Sortierung mit (?sort=<Spalte>&dir=asc|desc). Zahlen, Beträge (1.234,56 €), Datum (TT.MM.JJJJ) und Zeiten richtig.
  function sortKey(td) {
    if (td && td.hasAttribute('data-sort')) return [0, Number(td.getAttribute('data-sort'))];
    var t = (td ? td.innerText || td.textContent || '' : '').trim();
    var d = /^(\d{2})\.(\d{2})\.(\d{4})/.exec(t);
    if (d) return [0, Number(d[3] + d[2] + d[1])];
    var h = /^(\d{1,2}):(\d{2})(?!\d)/.exec(t);
    if (h && t.length <= 13) return [0, Number(h[1]) * 60 + Number(h[2])];
    var n = t.replace(/[€%\s\u00a0]/g, '').replace(/^(T\.|Std\.)/, '');
    if (/^[-−]?[\d.]*\d(,\d+)?$/.test(n)) return [0, Number(n.replace(/−/, '-').replace(/\./g, '').replace(',', '.'))];
    return [1, t.toLowerCase()];
  }
  function cmp(a, b) {
    if (a[0] !== b[0]) return a[0] - b[0];
    return a[0] === 0 ? a[1] - b[1] : String(a[1]).localeCompare(String(b[1]), 'de', { numeric: true });
  }
  function sortable(table, ti) {
    if (table.hasAttribute('data-nosort') || !table.tHead || !table.tBodies.length || table.tBodies.length > 1) return;
    var body = table.tBodies[0];
    if (body.rows.length < 2) return;
    var head = table.tHead.rows[table.tHead.rows.length - 1];
    if (Array.prototype.some.call(head.cells, function (c) { return c.colSpan > 1; })) return;
    var cols = head.cells.length;
    // Feste Zeilen (Summe/Gesamt, Zwischenüberschriften mit colspan, class="nosort") bleiben an ihrer Stelle;
    // sortiert wird jeweils der Block zwischen ihnen (z. B. Objekte und darunter „Allgemeine Kostenstellen“)
    function isFixed(r) {
      return r.cells.length !== cols || /^\s*(Summe|Gesamt)/i.test(r.cells[0] ? r.cells[0].textContent : '') || r.classList.contains('nosort');
    }
    var dataRows = Array.prototype.filter.call(body.rows, function (r) { return !isFixed(r); });
    if (dataRows.length < 2) return;
    // Ansichten auf derselben Adresse (?ansicht=…) haben eigene Tabellen – Sortierung je Ansicht merken
    var view = new URLSearchParams(location.search).get('ansicht');
    var key = 'vd-sort:' + location.pathname + (view ? '?' + view : '') + ':' + ti;
    function apply(i, dir) {
      var rows = Array.prototype.slice.call(body.rows);
      var out = [], block = [];
      function flush() { block.sort(function (a, b) { return cmp(sortKey(a.cells[i]), sortKey(b.cells[i])) * dir; }); out = out.concat(block); block = []; }
      rows.forEach(function (r) { if (isFixed(r)) { flush(); out.push(r); } else block.push(r); });
      flush();
      out.forEach(function (r) { body.appendChild(r); });
      Array.prototype.forEach.call(head.cells, function (c, j) { c.classList.remove('asc', 'desc'); if (j === i) c.classList.add(dir > 0 ? 'asc' : 'desc'); });
      var label = (head.cells[i].textContent || '').trim();
      // alle Exporte: CSV, PDF, Excel – Links und GET-Formulare (z. B. „PDF exportieren“)
      var dirS = dir > 0 ? 'asc' : 'desc';
      Array.prototype.forEach.call(document.querySelectorAll('a[data-export], a[href*=".csv"], a[href*=".pdf"], a[href*=".xlsx"], a[href*="pdf=1"], a[href*="format="], a[href*="export"]'), function (a) {
        if (!a.href || a.origin !== location.origin) return;
        var u = new URL(a.href, location.href); u.searchParams.set('sort', label); u.searchParams.set('dir', dirS); a.href = u.pathname + u.search + u.hash;
      });
      Array.prototype.forEach.call(document.querySelectorAll('form'), function (f) {
        if ((f.getAttribute('method') || 'get').toLowerCase() !== 'get') return;
        var exp = f.hasAttribute('data-export') || f.querySelector('[name=pdf],[name=format],[name=export]') || /\.(pdf|csv|xlsx)$/.test(f.getAttribute('action') || '');
        if (!exp) return;
        [['sort', label], ['dir', dirS]].forEach(function (kv) {
          var i = f.querySelector('input[type=hidden][name="' + kv[0] + '"]');
          if (!i) { i = document.createElement('input'); i.type = 'hidden'; i.name = kv[0]; f.appendChild(i); }
          i.value = kv[1];
        });
      });
    }
    // Listen mit Seitenzahlen: der Server sortiert alle Einträge (?sort=&dir=, zurück auf Seite 1)
    var server = table.hasAttribute('data-sort-server');
    var norm = function (t) { return (t || '').toLowerCase().replace(/[^a-z0-9äöüß]/g, ''); };
    var cur = new URLSearchParams(location.search);
    Array.prototype.forEach.call(head.cells, function (th, i) {
      if (!th.textContent.trim() || th.querySelector('input,button,select')) return;
      th.classList.add('sortable');
      th.title = 'Sortieren';
      // per Tastatur erreichbar (Tab, Enter/Leertaste), für Vorleseprogramme mit aria-sort
      th.tabIndex = 0;
      th.setAttribute('aria-sort', 'none');
      var label = (th.textContent || '').trim();
      if (server && cur.get('sort') && norm(cur.get('sort')) === norm(label)) {
        th.classList.add(cur.get('dir') === 'desc' ? 'desc' : 'asc');
        th.setAttribute('aria-sort', cur.get('dir') === 'desc' ? 'descending' : 'ascending');
      }
      function go() {
        var dir = th.classList.contains('asc') ? -1 : 1;
        if (server) {
          var u = new URL(location.href);
          u.searchParams.set('sort', label); u.searchParams.set('dir', dir > 0 ? 'asc' : 'desc'); u.searchParams.delete('seite');
          location.assign(u.pathname + u.search);
          return;
        }
        apply(i, dir);
        Array.prototype.forEach.call(head.cells, function (c) { if (c.hasAttribute('aria-sort')) c.setAttribute('aria-sort', 'none'); });
        th.setAttribute('aria-sort', dir > 0 ? 'ascending' : 'descending');
        try { ss && ss.setItem(key, JSON.stringify([i, dir])); } catch (e) {}
      }
      th.addEventListener('click', go);
      th.addEventListener('keydown', function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); go(); } });
    });
    if (server) return;
    try { var saved = ss && JSON.parse(ss.getItem(key) || 'null'); if (saved && saved[0] < cols) { apply(saved[0], saved[1]); head.cells[saved[0]].setAttribute('aria-sort', saved[1] > 0 ? 'ascending' : 'descending'); } } catch (e) {}
  }
  Array.prototype.forEach.call(document.querySelectorAll('table'), sortable);

  // ---- Filter wie in Excel (table[data-xfilter], Ahmed 19.11.): je Spaltenkopf ein ▾ mit den Werten der Spalte zum
  // An-/Abhaken (Suche, Alle/Keine). Mehrere Spalten zusammen; ausgeblendete Zeilen verlieren ihr Häkchen (Sammelaktionen
  // treffen nur Sichtbares). th[data-noxf] ohne Filter. Gemerkt je Tab. Ereignis „xfilter“ am Tisch (Summen neu rechnen).
  (function xfilters() {
    var tables = document.querySelectorAll('table[data-xfilter]');
    if (!tables.length) return;
    var st = document.createElement('style');
    st.textContent = '.xf-btn{border:0;background:none;padding:0 3px;margin-left:3px;font-size:11px;line-height:1;color:#8a8a90;cursor:pointer;border-radius:4px;vertical-align:middle}.xf-btn:hover{background:rgba(0,0,0,.06)}th.xf-on .xf-btn{color:#fff;background:var(--acc,#5A0E27)}.xf-pop{position:fixed;z-index:60;background:#fff;border:1px solid #e5e5ea;border-radius:12px;box-shadow:0 14px 36px -10px rgba(20,10,15,.22);padding:10px;width:260px;max-width:calc(100vw - 16px);font-size:13.5px;font-weight:400;text-align:left;color:#1d1d1f}.xf-pop input[type=search]{width:100%;margin:0 0 6px;height:34px;box-sizing:border-box}.xf-pop .xf-list{max-height:260px;overflow:auto;border-top:1px solid #eee;border-bottom:1px solid #eee;padding:4px 0}.xf-pop label{display:flex;gap:8px;align-items:center;padding:3px 2px;cursor:pointer;margin:0;font-weight:400}.xf-pop label input{width:auto;height:auto;margin:0}.xf-pop .xf-n{margin-left:auto;color:#8a8a90;font-size:12px}.xf-pop .xf-row{display:flex;gap:6px;justify-content:space-between;margin-top:8px}.xf-pop .xf-row a{font-size:12.5px;cursor:pointer}';
    document.head.appendChild(st);
    var open = null;
    function close() { if (open) { open.remove(); open = null; } }
    document.addEventListener('click', function (e) { if (open && !open.contains(e.target) && !(e.target.closest && e.target.closest('.xf-btn'))) close(); });
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape') close(); });
    window.addEventListener('scroll', function (e) { if (open && !(e.target && e.target.closest && e.target.closest('.xf-pop'))) close(); }, true);
    Array.prototype.forEach.call(tables, function (table, ti) {
      if (!table.tHead || !table.tBodies.length) return;
      var head = table.tHead.rows[table.tHead.rows.length - 1];
      var body = table.tBodies[0];
      var key = 'vd-xf:' + location.pathname + ':' + ti;
      var sel = {}; // Spalte → Set erlaubter Werte (fehlt = alles)
      try { var sv = JSON.parse((ss && ss.getItem(key)) || 'null'); if (sv) Object.keys(sv).forEach(function (k) { sel[k] = new Set(sv[k]); }); } catch (e) {}
      function val(r, i) { var c = r.cells[i]; var t = c ? (c.getAttribute('data-xf') != null ? c.getAttribute('data-xf') : c.textContent) : ''; t = (t || '').replace(/\s+/g, ' ').trim(); return t || '(leer)'; }
      function rows() { return Array.prototype.filter.call(body.rows, function (r) { return r.cells.length === head.cells.length && !r.classList.contains('nosort'); }); }
      var status = document.querySelector('[data-xf-status="' + (table.id || '') + '"]');
      // Suchfeld input[data-xf-search="<tabellen-id>"]: alle Wörter müssen in der Zeile vorkommen (ohne Groß/Klein, Umlaute egal)
      var search = table.id ? document.querySelector('input[data-xf-search="' + table.id + '"]') : null;
      function norm(t) { return (t || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/ß/g, 'ss'); }
      var q = [];
      if (search) {
        try { var sq = ss && ss.getItem(key + ':q'); if (sq && !search.value) search.value = sq; } catch (e) {}
        var setQ = function () { q = norm(search.value).split(/\s+/).filter(Boolean); };
        setQ();
        search.addEventListener('input', function () { setQ(); try { ss && ss.setItem(key + ':q', search.value); } catch (e) {} apply(); });
        search.addEventListener('keydown', function (e) { if (e.key === 'Enter') e.preventDefault(); });
      }
      function apply() {
        var all = rows(), shown = 0;
        all.forEach(function (r) {
          var ok = Object.keys(sel).every(function (k) { return sel[k].has(val(r, +k)); });
          if (ok && q.length) { var tx = norm(r.textContent); ok = q.every(function (w) { return tx.indexOf(w) >= 0; }); }
          r.style.display = ok ? '' : 'none';
          if (ok) shown++; else r.querySelectorAll('input[type=checkbox]').forEach(function (x) { x.checked = false; });
        });
        Array.prototype.forEach.call(head.cells, function (th, i) { th.classList.toggle('xf-on', !!sel[i]); });
        try { ss && ss.setItem(key, JSON.stringify(Object.keys(sel).reduce(function (o, k) { o[k] = Array.from(sel[k]); return o; }, {}))); } catch (e) {}
        if (status) {
          var on = Object.keys(sel).length + (q.length ? 1 : 0);
          status.innerHTML = '';
          if (on) {
            status.appendChild(document.createTextNode(shown + ' von ' + all.length + ' angezeigt · '));
            var a = document.createElement('a'); a.href = '#'; a.textContent = 'Filter zurücksetzen';
            a.addEventListener('click', function (e) { e.preventDefault(); sel = {}; if (search) { search.value = ''; q = []; try { ss && ss.removeItem(key + ':q'); } catch (x) {} } apply(); });
            status.appendChild(a);
          }
        }
        table.dispatchEvent(new CustomEvent('xfilter', { detail: { shown: shown, total: all.length } }));
      }
      Array.prototype.forEach.call(head.cells, function (th, i) {
        if (!th.textContent.trim() || th.hasAttribute('data-noxf')) return;
        var b = document.createElement('button');
        b.type = 'button'; b.className = 'xf-btn'; b.textContent = '▾'; b.title = 'Filtern'; b.setAttribute('aria-label', 'Filtern: ' + th.textContent.trim());
        th.appendChild(b);
        b.addEventListener('click', function (e) {
          e.preventDefault(); e.stopPropagation();
          if (open && open.dataset.col === ti + ':' + i) { close(); return; }
          close();
          // Werte aus den Zeilen, die die ANDEREN Filter durchlassen (wie Excel)
          var counts = new Map();
          rows().forEach(function (r) {
            var ok = Object.keys(sel).every(function (k) { return +k === i || sel[k].has(val(r, +k)); });
            if (!ok) return;
            var v = val(r, i); counts.set(v, (counts.get(v) || 0) + 1);
          });
          var vals = Array.from(counts.keys()).sort(function (a, b) { return a.localeCompare(b, 'de', { numeric: true }); });
          var pop = document.createElement('div'); pop.className = 'xf-pop'; pop.dataset.col = ti + ':' + i;
          var q = document.createElement('input'); q.type = 'search'; q.placeholder = 'Suchen …';
          var list = document.createElement('div'); list.className = 'xf-list';
          var cur = sel[i];
          var boxes = vals.map(function (v) {
            var l = document.createElement('label');
            var c = document.createElement('input'); c.type = 'checkbox'; c.value = v; c.checked = !cur || cur.has(v);
            var t = document.createElement('span'); t.textContent = v;
            var n = document.createElement('span'); n.className = 'xf-n'; n.textContent = counts.get(v);
            l.appendChild(c); l.appendChild(t); l.appendChild(n); list.appendChild(l);
            return c;
          });
          q.addEventListener('input', function () {
            var w = q.value.toLowerCase();
            boxes.forEach(function (c) { c.parentNode.style.display = !w || c.value.toLowerCase().indexOf(w) >= 0 ? '' : 'none'; });
          });
          var row1 = document.createElement('div'); row1.className = 'xf-row';
          function link(txt, fn) { var a = document.createElement('a'); a.textContent = txt; a.addEventListener('click', fn); return a; }
          row1.appendChild(link('Alle', function () { boxes.forEach(function (c) { if (c.parentNode.style.display !== 'none') c.checked = true; }); }));
          row1.appendChild(link('Keine', function () { boxes.forEach(function (c) { if (c.parentNode.style.display !== 'none') c.checked = false; }); }));
          row1.appendChild(link('Filter dieser Spalte entfernen', function () { delete sel[i]; close(); apply(); }));
          var row2 = document.createElement('div'); row2.className = 'xf-row';
          var ok = document.createElement('button'); ok.type = 'button'; ok.className = 'btn sm'; ok.textContent = 'Übernehmen';
          ok.addEventListener('click', function () {
            var on = boxes.filter(function (c) { return c.checked; }).map(function (c) { return c.value; });
            if (on.length === boxes.length) delete sel[i]; else sel[i] = new Set(on);
            close(); apply();
          });
          var cancel = document.createElement('button'); cancel.type = 'button'; cancel.className = 'btn sm sec'; cancel.textContent = 'Abbrechen';
          cancel.addEventListener('click', close);
          row2.appendChild(cancel); row2.appendChild(ok);
          pop.appendChild(q); pop.appendChild(list); pop.appendChild(row1); pop.appendChild(row2);
          document.body.appendChild(pop); open = pop;
          var r = b.getBoundingClientRect(), w = pop.offsetWidth, h = pop.offsetHeight;
          pop.style.left = Math.max(8, Math.min(r.left, window.innerWidth - w - 8)) + 'px';
          pop.style.top = (r.bottom + 4 + h > window.innerHeight ? Math.max(8, r.top - h - 4) : r.bottom + 4) + 'px';
          q.focus();
        });
      });
      if (Object.keys(sel).length || q.length) apply();
    });
  })();

  // ---- Gruppierte Tabellen (Nach-/Plan-Kalkulation je Kunde / Auftragsgruppe, data-grp-sort): Klick auf die Überschrift
  // sortiert die Gruppen nach ihrer Summenzeile und die Objekte darin nach derselben Spalte. Zeilen vor der ersten Gruppe
  // (Gesamt) und danach (allgemeine Kostenstellen) bleiben stehen, „ohne Auftragsgruppe“ bleibt zuletzt (Ahmed 16.11.).
  Array.prototype.forEach.call(document.querySelectorAll('table[data-grp-sort]'), function (table, ti) {
    if (!table.tHead || !table.tBodies.length) return;
    var body = table.tBodies[0];
    var head = table.tHead.rows[table.tHead.rows.length - 1];
    var key = 'vd-grpsort:' + location.pathname + ':' + location.search.replace(/[?&](sort|dir)=[^&]*/g, '') + ':' + ti;
    function apply(i, dir) {
      var rows = Array.prototype.slice.call(body.rows);
      var pre = [], blocks = [], post = [], cur = null;
      rows.forEach(function (r) {
        var hk = r.getAttribute('data-grp-head');
        if (hk !== null) { cur = { head: r, key: hk, kids: [] }; blocks.push(cur); return; }
        var ck = r.getAttribute('data-grp');
        if (ck !== null && cur && ck === cur.key) { cur.kids.push(r); return; }
        (blocks.length ? post : pre).push(r);
      });
      function by(a, b) { return cmp(sortKey(a.cells[i]), sortKey(b.cells[i])) * dir; }
      blocks.sort(function (a, b) {
        if (a.key === '~ohne' || b.key === '~ohne') return a.key === b.key ? 0 : a.key === '~ohne' ? 1 : -1;
        return by(a.head, b.head);
      });
      blocks.forEach(function (b) { b.kids.sort(by); });
      pre.forEach(function (r) { body.appendChild(r); });
      blocks.forEach(function (b) { body.appendChild(b.head); b.kids.forEach(function (r) { body.appendChild(r); }); });
      post.forEach(function (r) { body.appendChild(r); });
      Array.prototype.forEach.call(head.cells, function (c, j) {
        c.classList.remove('asc', 'desc');
        c.setAttribute('aria-sort', j === i ? (dir > 0 ? 'ascending' : 'descending') : 'none');
        if (j === i) c.classList.add(dir > 0 ? 'asc' : 'desc');
      });
    }
    Array.prototype.forEach.call(head.cells, function (th, i) {
      if (!th.textContent.trim()) return;
      th.classList.add('sortable');
      th.title = 'Sortieren';
      th.tabIndex = 0;
      th.setAttribute('aria-sort', 'none');
      function go() {
        var dir = th.classList.contains('asc') ? -1 : 1;
        apply(i, dir);
        try { ss && ss.setItem(key, JSON.stringify([i, dir])); } catch (e) {}
      }
      th.addEventListener('click', go);
      th.addEventListener('keydown', function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); go(); } });
    });
    try { var saved = ss && JSON.parse(ss.getItem(key) || 'null'); if (saved && saved[0] < head.cells.length) apply(saved[0], saved[1]); } catch (e) {}
  });

  // ---- Listen filtern: <input data-filter-list="CSS-Selektor"> blendet nicht passende Einträge aus ----
  document.querySelectorAll('[data-filter-list]').forEach(function (inp) {
    if (inp.dataset.filterWired) return;
    inp.dataset.filterWired = '1';
    var sel = inp.getAttribute('data-filter-list');
    inp.addEventListener('input', function () {
      var t = inp.value.toLowerCase().trim();
      document.querySelectorAll(sel).forEach(function (l) {
        l.hidden = !!t && l.textContent.toLowerCase().indexOf(t) < 0;
      });
    });
  });

  // ---- Dropdown-Menüs ----
  var menus = document.querySelectorAll('details.dd');
  Array.prototype.forEach.call(menus, function (d) {
    d.addEventListener('toggle', function () {
      if (d.open) Array.prototype.forEach.call(menus, function (o) { if (o !== d && !o.contains(d)) o.open = false; });
    });
  });
  document.addEventListener('click', function (e) {
    Array.prototype.forEach.call(menus, function (d) { if (d.open && !d.contains(e.target)) d.open = false; });
  });
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape') Array.prototype.forEach.call(menus, function (d) { d.open = false; });
    var tag = (document.activeElement && document.activeElement.tagName) || '';
    if (e.key === '/' && !/INPUT|TEXTAREA|SELECT/.test(tag)) {
      var s = document.getElementById('q'); if (s) { e.preventDefault(); s.focus(); }
    }
  });
  // Tags/Sprachen als Buttons („Chips“) wie Fortytools: Enter oder Auswahl fügt hinzu, × entfernt
  Array.prototype.forEach.call(document.querySelectorAll('[data-chips]'), function (box) {
    var name = box.getAttribute('data-chips'), inp = box.querySelector('input:not([type=hidden])');
    var strict = box.hasAttribute('data-strict'), list = inp && inp.list;
    function has(v) { return Array.prototype.some.call(box.querySelectorAll('input[type=hidden]'), function (h) { return h.value.toLowerCase() === v.toLowerCase(); }); }
    function add(v) {
      v = (v || '').trim().replace(/[,;]+$/, ''); if (!v || has(v)) { inp.value = ''; return; }
      if (strict && list && !Array.prototype.some.call(list.options, function (o) { return o.value === v; })) return;
      var c = document.createElement('span'); c.className = 'chip'; c.textContent = v;
      var b = document.createElement('button'); b.type = 'button'; b.textContent = '×'; b.setAttribute('aria-label', v + ' entfernen');
      var h = document.createElement('input'); h.type = 'hidden'; h.name = name; h.value = v;
      c.appendChild(b); c.appendChild(h); box.insertBefore(c, inp); inp.value = '';
      box.closest('form') && box.closest('form').dispatchEvent(new Event('input', { bubbles: true }));
    }
    if (!inp) return;
    box._vdAdd = add;
    if (box._vdPending) {
      Array.prototype.forEach.call(box.querySelectorAll('.chip:not(.fixed)'), function (c) { c.remove(); });
      box._vdPending.forEach(function (v) { add(v); });
      box._vdPending = null;
    }
    inp.addEventListener('keydown', function (e) {
      if (e.key === 'Enter' || e.key === ',') { e.preventDefault(); add(inp.value); }
      else if (e.key === 'Backspace' && !inp.value) { var l = box.querySelectorAll('.chip:not(.fixed)'); if (l.length) l[l.length - 1].remove(); }
    });
    inp.addEventListener('change', function () { add(inp.value); });
    inp.addEventListener('blur', function () { if (!strict) add(inp.value); });
    box.addEventListener('click', function (e) {
      if (e.target.tagName === 'BUTTON' && e.target.parentNode.classList.contains('chip')) e.target.parentNode.remove();
      else if (e.target === box) inp.focus();
    });
  });
  // Mehrfachauswahl (z. B. Mitarbeiter im Einzelauftrag): Auswahlliste mit Suche fügt einen Chip hinzu, × entfernt
  Array.prototype.forEach.call(document.querySelectorAll('[data-multi]'), function (box) {
    var name = box.getAttribute('data-multi'), sel = box.querySelector('select');
    if (!sel) return;
    function sync() {
      var taken = {};
      Array.prototype.forEach.call(box.querySelectorAll('input[type=hidden]'), function (h) { taken[h.value] = 1; });
      Array.prototype.forEach.call(sel.options, function (o) { if (o.value) o.disabled = !!taken[o.value]; });
    }
    sel.addEventListener('change', function () {
      var o = sel.options[sel.selectedIndex];
      if (!o || !o.value) return;
      var c = document.createElement('span'); c.className = 'chip'; c.textContent = o.getAttribute('data-label') || o.textContent;
      var b = document.createElement('button'); b.type = 'button'; b.textContent = '×'; b.setAttribute('aria-label', 'entfernen');
      var h = document.createElement('input'); h.type = 'hidden'; h.name = name; h.value = o.value;
      c.appendChild(b); c.appendChild(h); box.querySelector('.multi-chips').appendChild(c);
      sel.value = ''; if (sel._cbLabel) sel._cbLabel(); sync();
      box.closest('form') && box.closest('form').dispatchEvent(new Event('input', { bubbles: true }));
    });
    box.addEventListener('click', function (e) {
      if (e.target.tagName === 'BUTTON' && e.target.parentNode.classList.contains('chip')) {
        e.target.parentNode.remove(); sync();
        box.closest('form') && box.closest('form').dispatchEvent(new Event('input', { bubbles: true }));
      }
    });
    sync();
  });
  // Globale Suche: Vorschau unter dem Suchfeld (wie Fortytools), je Bereich bis 5 Treffer
  (function () {
    var q = document.getElementById('q'); if (!q) return;
    var form = q.closest('form'); var drop = document.createElement('div'); drop.className = 'sdrop'; drop.hidden = true;
    form.appendChild(drop); q.setAttribute('autocomplete', 'off');
    var timer = null, seq = 0, links = [], act = -1;
    function esc(t) { var d = document.createElement('div'); d.textContent = t == null ? '' : String(t); return d.innerHTML; }
    function mark(t, words) {
      var low = String(t).toLowerCase(), out = '', i = 0;
      while (i < t.length) {
        var best = -1, len = 0;
        words.forEach(function (w) { var p = low.indexOf(w, i); if (p >= 0 && (best < 0 || p < best)) { best = p; len = w.length; } });
        if (best < 0) { out += esc(t.slice(i)); break; }
        out += esc(t.slice(i, best)) + '<mark>' + esc(t.slice(best, best + len)) + '</mark>'; i = best + len;
      }
      return out;
    }
    function render(res) {
      var words = res.q.toLowerCase().split(' ').filter(Boolean);
      if (!res.groups.length) { drop.innerHTML = '<div class="sd-none">Nichts gefunden</div>'; drop.hidden = false; links = []; return; }
      var h = '';
      res.groups.forEach(function (g) {
        h += '<div class="sd-grp">';
        g.hits.forEach(function (x, i) {
          h += '<a class="sd-row" href="' + esc(x.href) + '"><span class="sd-type">' + (i === 0 ? esc(g.type) : '') + '</span>' +
            '<span class="sd-main"><b>' + mark(x.label, words) + '</b>' + (x.sub ? ' <span class="sd-sub">' + esc(x.sub) + '</span>' : '') +
            '<span class="sd-snip">' + mark(x.snippet, words) + '</span></span></a>';
        });
        if (g.more) h += '<a class="sd-more" href="/suche?q=' + encodeURIComponent(res.q) + '&typ=' + encodeURIComponent(g.type) + '">… und einige weitere</a>';
        h += '</div>';
      });
      h += '<a class="sd-all" href="/suche?q=' + encodeURIComponent(res.q) + '">Alle Ergebnisse anzeigen (Enter)</a>';
      drop.innerHTML = h; drop.hidden = false; links = [].slice.call(drop.querySelectorAll('a')); act = -1;
    }
    function run() {
      var v = q.value.trim(); if (v.length < 2) { drop.hidden = true; return; }
      var my = ++seq;
      fetch('/suche.json?q=' + encodeURIComponent(v), { credentials: 'same-origin' }).then(function (r) { return r.ok ? r.json() : null; })
        .then(function (res) { if (res && my === seq && document.activeElement === q) render(res); }).catch(function () {});
    }
    q.addEventListener('input', function () { clearTimeout(timer); timer = setTimeout(run, 180); });
    q.addEventListener('focus', function () { if (q.value.trim().length >= 2) run(); });
    q.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') { drop.hidden = true; return; }
      if (drop.hidden || !links.length) return;
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault(); act = e.key === 'ArrowDown' ? Math.min(links.length - 1, act + 1) : Math.max(-1, act - 1);
        links.forEach(function (l, i) { l.classList.toggle('act', i === act); }); if (links[act]) links[act].scrollIntoView({ block: 'nearest' });
      } else if (e.key === 'Enter' && act >= 0) { e.preventDefault(); location.href = links[act].href; }
    });
    document.addEventListener('click', function (e) { if (!form.contains(e.target)) drop.hidden = true; });
  })();
  // ---- Neue Oberfläche: Zeilen mit vielen Knöpfen → „⋮“-Menü (Ahmed 13.11., Vorbild Blink) ----
  // Klappmenüs (details.dd): ragt das Menü rechts aus dem Fenster, öffnet es nach links (Ahmed 15.11.)
  document.addEventListener(
    'toggle',
    function (ev) {
      var d = ev.target;
      if (!d || !d.matches || !d.matches('details.dd') || !d.open) return;
      var drop = d.querySelector(':scope > .drop');
      if (!drop || drop.classList.contains('right')) return;
      var r = drop.getBoundingClientRect();
      if (r.right > document.documentElement.clientWidth - 8) drop.classList.add('right', 'auto-right');
    },
    true,
  );
  if (document.body.classList.contains('nui')) {
    Array.prototype.forEach.call(document.querySelectorAll('main tr, main .row, main li'), function (tr) {
      if (tr.closest('.kb') || tr.closest('[data-nokb]') || tr.closest('.ib-list') || tr.closest('form.edit')) return;
      if (tr.querySelector('input:not([type=hidden]):not([type=checkbox]), select, textarea')) return;
      var cell = null, best = 0;
      Array.prototype.forEach.call(tr.querySelectorAll(':scope > td, :scope > div, :scope > span'), function (td) {
        var n = td.querySelectorAll('a.btn, button.btn').length;
        if (n > best) { best = n; cell = td; }
      });
      if (!cell || best < 3 || cell.hasAttribute('data-nokb') || cell.querySelector('[data-nokb]')) return;
      var d = document.createElement('details'); d.className = 'kb';
      d.innerHTML = '<summary aria-label="Aktionen" title="Aktionen">⋮</summary><div class="kb-pop"></div>';
      var pop = d.querySelector('.kb-pop');
      Array.prototype.slice.call(cell.childNodes).forEach(function (n) { pop.appendChild(n); });
      cell.appendChild(d);
    });
    // Minimalismus (Ahmed 02.12.): im Seitenkopf höchstens 2 Knöpfe sichtbar (Hauptaktion zuerst), Rest unter „⋯“
    Array.prototype.forEach.call(document.querySelectorAll('main .pagehead'), function (ph) {
      if (document.documentElement.classList.contains('in-dlg')) return;
      var btns = Array.prototype.filter.call(ph.querySelectorAll('a.btn, button.btn, form.inline-form'), function (b) {
        if (b.closest('details, .kb')) return false;
        if (b.matches('a.btn, button.btn') && b.closest('form.inline-form')) return false;
        return true;
      });
      if (btns.length < 4) return;
      var isMain = function (b) { var x = b.matches('form') ? b.querySelector('.btn') : b; return x && !/\b(sec|ghost|danger|light|out)\b/.test(x.className); };
      var keep = [], main = btns.filter(isMain)[0];
      if (main) keep.push(main);
      btns.forEach(function (b) { if (keep.length < 2 && keep.indexOf(b) < 0) keep.push(b); });
      var rest = btns.filter(function (b) { return keep.indexOf(b) < 0; });
      if (!rest.length) return;
      var d = document.createElement('details'); d.className = 'kb ph-more';
      d.innerHTML = '<summary aria-label="Weitere Aktionen" title="Weitere Aktionen">⋯</summary><div class="kb-pop"></div>';
      var pop = d.querySelector('.kb-pop');
      rest[0].parentNode.insertBefore(d, rest[0]);
      rest.forEach(function (b) { pop.appendChild(b); });
    });
    document.addEventListener('click', function (e) {
      Array.prototype.forEach.call(document.querySelectorAll('details.kb[open]'), function (k) { if (!k.contains(e.target)) k.open = false; });
    });
    // ---- Schritt für Schritt beim Neu-Anlegen (Ahmed 13.11.: „Eingabe, bei der man durchgeführt wird und immer auf Weiter geht“) ----
    // Nur neue Datensätze (data-version ohne Zahl) oder data-wizard; Abschnitte = Überschriften im Formular, sonst je 4 Felder.
    (function wizard() {
      return; // Ahmed 02.12.: überall normal auf einer Seite, nicht schrittweise
      var wzOff = false, wzSet = null; try { wzSet = localStorage.getItem('vd_wz'); } catch (e) {}
      wzOff = wzSet === 'off';
      // Automatische Browser-Tests füllen alle Felder auf einmal: dort aus, ausser ausdrücklich eingeschaltet (vd_wz=on)
      if (navigator.webdriver && wzSet !== 'on') return;
      var forms = Array.prototype.filter.call(document.querySelectorAll('main form'), function (f) {
        if ((f.getAttribute('method') || '').toLowerCase() !== 'post' || f.hasAttribute('data-nowizard') || f.querySelector('[data-step]')) return false;
        if (!f.hasAttribute('data-wizard')) {
          var v = f.getAttribute('data-version');
          if (v === null || /[0-9]/.test(v)) return false;
        }
        return f.querySelectorAll('label').length >= 6;
      });
      forms.forEach(function (f) {
        if (wzOff) {
          var sw = document.createElement('p'); sw.className = 'wz-switch';
          sw.innerHTML = '<button type="button" class="wz-all">Schritt für Schritt eingeben</button>';
          f.insertBefore(sw, f.firstChild);
          sw.querySelector('button').onclick = function () { try { localStorage.removeItem('vd_wz'); } catch (e) {} location.reload(); };
          return;
        }
        var foot = null, steps = [], cur = null;
        Array.prototype.slice.call(f.children).forEach(function (e) {
          if (e.matches('.actions,.formfoot')) { foot = e; return; }
          if (e.tagName === 'SCRIPT' || (e.tagName === 'INPUT' && e.type === 'hidden')) return;
          if (/^H[23]$/.test(e.tagName)) { cur = { title: e.textContent.replace('*', '').replace(/[(].*[)]/, '').trim(), els: [e] }; steps.push(cur); return; }
          if (!cur) { cur = { title: '', els: [] }; steps.push(cur); }
          cur.els.push(e);
        });
        function hasField(els) {
          return els.some(function (e) { return e.matches('input:not([type=hidden]),select,textarea') || e.querySelector('input:not([type=hidden]),select,textarea'); });
        }
        steps = steps.filter(function (s) { return hasField(s.els); });
        if (steps.length < 2) {
          var grids = Array.prototype.filter.call(f.querySelectorAll('.grid'), function (g) { return g.closest('form') === f; });
          var g = grids.sort(function (a, b) { return b.children.length - a.children.length; })[0];
          if (!g || g.children.length < 6) return;
          steps = []; var kids = Array.prototype.slice.call(g.children).filter(function (k) { return !k.matches('.formfoot'); });
          for (var i = 0; i < kids.length; i += 4) {
            var first = kids[i].querySelector('label');
            steps.push({ title: first ? first.textContent.replace('*', '').trim() : '', els: kids.slice(i, i + 4) });
          }
          // Rest des Formulars (ausserhalb des Rasters) gehört zum letzten Schritt
          Array.prototype.slice.call(f.children).forEach(function (e) {
            if (e === g || e === foot || e.contains(g) || e.tagName === 'SCRIPT' || (e.tagName === 'INPUT' && e.type === 'hidden')) return;
            if (hasField([e])) steps[steps.length - 1].els.push(e);
          });
        }
        if (steps.length < 2 || !foot) return;
        steps.forEach(function (s, n) { if (!s.title) s.title = 'Schritt ' + (n + 1); if (/^H[23]$/.test(s.els[0].tagName)) { s.els[0].classList.add('wz-hh'); s.els[0].style.setProperty('display', 'none', 'important'); } });
        var bar = document.createElement('div'); bar.className = 'wz-bar';
        bar.innerHTML = '<div class="wz-top"><div><div class="wz-n"></div><b></b></div><button type="button" class="wz-all">Alle Felder auf einmal anzeigen</button></div><div class="wz-prog"><span></span></div><ol class="wz-dots"></ol>';
        var dots = bar.querySelector('.wz-dots');
        steps.forEach(function (s, n) {
          var li = document.createElement('li'); var b = document.createElement('button'); b.type = 'button';
          b.innerHTML = '<i>' + (n + 1) + '</i><span></span>'; b.querySelector('span').textContent = s.title;
          b.onclick = function () { if (n < at || okUpTo(n)) show(n); };
          li.appendChild(b); dots.appendChild(li);
        });
        var firstEl = steps[0].els[0]; if (firstEl.parentNode !== f) { var gp = firstEl.closest('.grid'); if (gp) firstEl = gp; } firstEl.parentNode.insertBefore(bar, firstEl);
        var nav = document.createElement('div'); nav.className = 'wz-nav';
        nav.innerHTML = '<button type="button" class="btn sec" data-wz-back>‹ Zurück</button><button type="button" class="btn" data-wz-next>Weiter ›</button>';
        foot.appendChild(nav);
        var back = nav.querySelector('[data-wz-back]'), next = nav.querySelector('[data-wz-next]'), at = 0;
        function fieldsOf(s) {
          var out = [];
          s.els.forEach(function (e) {
            if (e.matches('input,select,textarea')) out.push(e);
            Array.prototype.forEach.call(e.querySelectorAll('input,select,textarea'), function (x) { out.push(x); });
          });
          return out.filter(function (x) { return x.type !== 'hidden' && !x.closest('[hidden]') && !x.disabled; });
        }
        function valid(n, report) {
          var fs = fieldsOf(steps[n]);
          for (var i = 0; i < fs.length; i++) if (!fs[i].checkValidity()) {
            if (report) {
              show(n); var x = fs[i];
              if (!x.offsetParent) {
                var vis = Array.prototype.filter.call(x.parentElement.querySelectorAll('input,button'), function (y) { return y.offsetParent && y.type !== 'hidden'; })[0];
                if (vis && vis.setCustomValidity) { vis.setCustomValidity('Bitte auswählen.'); vis.reportValidity(); vis.addEventListener('input', function () { vis.setCustomValidity(''); }, { once: true }); setTimeout(function () { vis.setCustomValidity(''); }, 4000); }
                else x.parentElement.scrollIntoView({ block: 'center' });
              } else x.reportValidity();
            }
            return false;
          }
          return true;
        }
        function okUpTo(n) { for (var i = at; i < n; i++) if (!valid(i, true)) return false; return true; }
        function off(e, hide) {
          e.classList.toggle('wz-off', hide);
          if (hide) { if (!e.hasAttribute('data-wz-d')) e.setAttribute('data-wz-d', e.style.getPropertyValue('display')); e.style.setProperty('display', 'none', 'important'); }
          else if (e.hasAttribute('data-wz-d')) { var d = e.getAttribute('data-wz-d'); e.removeAttribute('data-wz-d'); if (d) e.style.display = d; else e.style.removeProperty('display'); }
        }
        function show(n) {
          at = n;
          steps.forEach(function (s, i) { s.els.forEach(function (e) { off(e, i !== n); }); });
          var last = n === steps.length - 1;
          Array.prototype.forEach.call(foot.children, function (c) { if (c !== nav) off(c, !last); });
          off(back, n === 0); off(next, last);
          nav.classList.toggle('wz-last', last);
          bar.querySelector('.wz-n').textContent = 'Schritt ' + (n + 1) + ' von ' + steps.length;
          bar.querySelector('b').textContent = steps[n].title;
          bar.querySelector('.wz-prog span').style.width = Math.round((n + 1) / steps.length * 100) + '%';
          Array.prototype.forEach.call(dots.querySelectorAll('button'), function (b, i) { b.classList.toggle('on', i === n); b.classList.toggle('done', i < n); });
        }
        function goNext() {
          if (!valid(at, true)) return;
          show(Math.min(steps.length - 1, at + 1));
          var fs = fieldsOf(steps[at]); if (fs[0]) try { fs[0].focus({ preventScroll: true }); } catch (e) {}
          bar.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
        }
        next.onclick = goNext;
        back.onclick = function () { show(Math.max(0, at - 1)); bar.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); };
        bar.querySelector('.wz-all').onclick = function () {
          try { localStorage.setItem('vd_wz', 'off'); } catch (e) {}
          steps.forEach(function (s) { s.els.forEach(function (e) { off(e, false); e.classList.remove('wz-hh'); if (/^H[23]$/.test(e.tagName)) e.style.removeProperty('display'); }); });
          Array.prototype.forEach.call(foot.children, function (c) { off(c, false); });
          nav.remove(); bar.remove();
        };
        f.addEventListener('keydown', function (e) {
          if (e.key !== 'Enter' || !bar.isConnected || at === steps.length - 1) return;
          var t = e.target; if (t.tagName === 'TEXTAREA' || t.tagName === 'BUTTON' || t.closest('.cbx')) return;
          e.preventDefault(); goNext();
        });
        // Beim Speichern: ungültiges Feld in einem anderen Schritt → dorthin springen
        f.addEventListener('invalid', function (e) {
          if (!bar.isConnected) return;
          for (var i = 0; i < steps.length; i++) if (fieldsOf(steps[i]).indexOf(e.target) >= 0) { if (i !== at) show(i); break; }
        }, true);
        // Fehlermeldung vom Server (z. B. „Bitte den Tariflohn wählen“) → gleich zum Schritt, um den es geht
        var start = 0, ferr = document.querySelector('.flash.err');
        if (ferr) {
          var et = ferr.textContent.toLowerCase(), best = 0;
          steps.forEach(function (s, n) {
            var words = {};
            s.els.forEach(function (e) {
              Array.prototype.forEach.call(e.querySelectorAll ? e.querySelectorAll('label,b,strong,h2,h3') : [], function (l) {
                l.textContent.toLowerCase().split(/[^a-zäöüß]+/).forEach(function (w) { if (w.length >= 5) words[w] = 1; });
              });
              if (/^(H2|H3|LABEL)$/.test(e.tagName)) e.textContent.toLowerCase().split(/[^a-zäöüß]+/).forEach(function (w) { if (w.length >= 5) words[w] = 1; });
            });
            var sc = Object.keys(words).filter(function (w) { return et.indexOf(w) >= 0; }).length;
            if (sc > best) { best = sc; start = n; }
          });
        }
        show(start);
      });
    })();
  }

  // ---- Tabellenköpfe bleiben beim Scrollen oben stehen (Ahmed 29.10.: „Überschriften sollen mitscrollen“) ----
  // Eigene Kopie des Tabellenkopfs (position:fixed) statt CSS sticky – viele Tabellen liegen in seitlich scrollenden
  // Hüllen, dort greift sticky nicht. Spaltenbreiten und seitliches Scrollen werden übernommen, Klick sortiert weiter.
  (function stickyHeads() {
    var tables = Array.prototype.filter.call(document.querySelectorAll('table'), function (t) {
      return t.tHead && t.tBodies.length && t.tBodies[0].rows.length >= 8 && !t.hasAttribute('data-nostick') &&
        !t.closest('.sticky-clone');
    });
    if (!tables.length) return;
    function topOffset() {
      var off = 0;
      document.querySelectorAll('.top, .apphead, .ls-tabs-sticky').forEach(function (el) {
        var cs = getComputedStyle(el);
        if (cs.position !== 'sticky' && cs.position !== 'fixed') return;
        var r = el.getBoundingClientRect();
        if (r.top <= 1 && r.bottom > off) off = r.bottom;
      });
      return off;
    }
    function clipBox(el) {
      var l = -Infinity, r = Infinity;
      for (var p = el.parentElement; p && p !== document.body; p = p.parentElement) {
        var ox = getComputedStyle(p).overflowX;
        if (ox === 'auto' || ox === 'scroll' || ox === 'hidden') {
          var b = p.getBoundingClientRect();
          if (b.left > l) l = b.left;
          if (b.right < r) r = b.right;
        }
      }
      return { l: l, r: r };
    }
    var items = tables.map(function (t) {
      var box = document.createElement('div');
      box.className = 'sticky-clone';
      box.setAttribute('aria-hidden', 'true');
      box.style.cssText = 'position:fixed;z-index:15;overflow:hidden;display:none;pointer-events:auto;background:#fff;box-shadow:0 2px 4px rgba(0,0,0,.08)';
      var ct = t.cloneNode(false);
      ct.removeAttribute('id');
      ct.style.margin = '0';
      ct.style.tableLayout = 'fixed';
      box.appendChild(ct);
      document.body.appendChild(box);
      return { t: t, box: box, ct: ct, built: false };
    });
    function build(it) {
      var head = it.t.tHead.cloneNode(true);
      head.querySelectorAll('input,select,textarea,button').forEach(function (x) { x.disabled = true; x.tabIndex = -1; });
      it.ct.innerHTML = '';
      it.ct.appendChild(head);
      var src = it.t.tHead.querySelectorAll('th,td'), dst = head.querySelectorAll('th,td');
      for (var i = 0; i < src.length; i++) {
        var w = src[i].getBoundingClientRect().width;
        dst[i].style.width = w + 'px';
        dst[i].style.minWidth = w + 'px';
        dst[i].style.maxWidth = w + 'px';
        (function (o) {
          dst[i].addEventListener('click', function (ev) { ev.preventDefault(); o.click(); setTimeout(function () { it.built = false; update(); }, 0); });
        })(src[i]);
      }
      it.ct.style.width = it.t.getBoundingClientRect().width + 'px';
      it.built = true;
    }
    var raf = 0;
    function update() {
      raf = 0;
      var off = topOffset();
      items.forEach(function (it) {
        var th = it.t.tHead, r = it.t.getBoundingClientRect(), hr = th.getBoundingClientRect();
        var show = hr.height > 0 && hr.top < off && r.bottom - hr.height > off;
        if (!show) { it.box.style.display = 'none'; return; }
        if (!it.built) build(it);
        var c = clipBox(it.t);
        var left = Math.max(r.left, c.l, 0), right = Math.min(r.right, c.r, window.innerWidth);
        if (right <= left) { it.box.style.display = 'none'; return; }
        it.box.style.display = 'block';
        it.box.style.top = off + 'px';
        it.box.style.left = left + 'px';
        it.box.style.width = right - left + 'px';
        it.ct.style.transform = 'translateX(' + (r.left - left) + 'px)';
      });
    }
    function later() { if (!raf) raf = requestAnimationFrame(update); }
    window.addEventListener('scroll', later, { passive: true, capture: true });
    window.addEventListener('resize', function () { items.forEach(function (it) { it.built = false; }); later(); });
    update();
  })();


  // ---- Minimalismus (Ahmed 02.12.): Hilfetexte unter Feldern stehen hinter einem kleinen „?“ an der Beschriftung ----
  // Nur reine Erklärtexte (kein Link/Knopf/Feld darin, keine Warnung); Antippen zeigt den Text wieder.
  if (document.body.classList.contains('nui')) {
    document.querySelectorAll('main form .grid>div, main form .grid>label, main form .field').forEach(function (box) {
      var lab = box.querySelector(':scope>label');
      if (!lab || lab.querySelector('.hlp')) return;
      var tips = Array.prototype.filter.call(box.children, function (el) {
        if (!el.matches('.small,.mut,small,p.hint,.hint')) return false;
        if (el.matches('.warn,.err,.bad,.flash,[data-sum],[data-keep],[role=alert]') || el.querySelector('a,button,input,select,textarea,b,strong')) return false;
        var t = (el.textContent || '').trim();
        if (t.length < 20 || /[0-9],[0-9]{2} ?€/.test(t)) return false;
        var c = getComputedStyle(el).color; if (/rgb\((1[5-9][0-9]|2[0-9][0-9]), ?([0-9]{1,2}), ?([0-9]{1,2})\)/.test(c)) return false;
        return !!el.previousElementSibling;
      });
      if (!tips.length) return;
      var b = document.createElement('button');
      b.type = 'button'; b.className = 'hlp'; b.textContent = '?'; b.setAttribute('aria-label', 'Hilfe');
      b.title = tips.map(function (el) { return el.textContent.trim(); }).join('\n');
      tips.forEach(function (el) { el.classList.add('hlp-txt'); });
      b.addEventListener('click', function (e) { e.preventDefault(); e.stopPropagation(); box.classList.toggle('hlp-open'); });
      lab.appendChild(b);
    });
  }

  // Beschäftigungsart-Chip folgt der Auswahl
  var emp = document.getElementById('employment_type'), ec = document.querySelector('[data-emp-chip]');
  if (emp && ec) emp.addEventListener('change', function () { ec.textContent = emp.value ? emp.options[emp.selectedIndex].text : 'Beschäftigungsart'; ec.classList.toggle('chip-ph', !emp.value); });
})();
`;
