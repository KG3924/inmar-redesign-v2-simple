// Spare Parts storefront (pilot) for the In-Mar site.
// Reads the public catalog view "storefront_parts" and sends quote requests to the
// "submit-web-quote-request" Edge Function. Quote only: no prices, no cart, no payment.
// All catalog and saved data is put on the page with textContent / DOM nodes, never innerHTML.

(function () {
  'use strict';

  // Public browser config (same public key the parts app ships). Never a service-role key.
  var SUPABASE_URL = 'https://tlxioipgywozonrgjvvs.supabase.co';
  var SUPABASE_PUBLIC_KEY = 'sb_publishable_UIhXT6BJLiMU_-eV13RRyA_T5b89806';
  var CATALOG_COLUMNS = 'part_number,web_description,fits,category,lead_time,stock_band,photo_on_website';
  var CATALOG_URL = SUPABASE_URL + '/rest/v1/storefront_parts?select=' + CATALOG_COLUMNS + '&order=category.asc,part_number.asc';
  var SUBMIT_URL = SUPABASE_URL + '/functions/v1/submit-web-quote-request';
  // Cloudflare Turnstile public site key. Leave blank until Turnstile is set up;
  // when blank, the widget stays hidden and the server skips Turnstile until TURNSTILE_SECRET_KEY is set.
  var TURNSTILE_SITE_KEY = '';

  var STORAGE_KEY = 'inmar_spare_parts_quote_request_v1';
  var MAX_LINES = 40;
  var MAX_QTY = 9999;
  var CONTACT_EMAIL = 'info@inmarsystems.com';
  var CONTACT_PHONE = '(225) 430-9111';
  var CONTACT_PHONE_TEL = '+12254309111';

  var catalog = [];
  var catalogState = 'loading'; // loading | ready | empty | unavailable
  var requestLines = [];
  var pendingRequestId = null;
  var turnstileToken = '';
  var turnstileWidgetId = null;

  function generateRequestId() {
    if (window.crypto && typeof window.crypto.randomUUID === 'function') {
      return window.crypto.randomUUID();
    }
    return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, function (c) {
      var r = Math.floor(Math.random() * 16);
      var v = c === 'x' ? r : ((r & 0x3) | 0x8);
      return v.toString(16);
    });
  }

  function clearPendingRequestId() {
    pendingRequestId = null;
  }

  function resetTurnstile() {
    turnstileToken = '';
    if (window.turnstile && turnstileWidgetId !== null) {
      try { window.turnstile.reset(turnstileWidgetId); } catch (e) {}
    }
  }

  function setupTurnstile() {
    var box = $('turnstile-container');
    if (!box || !TURNSTILE_SITE_KEY) return;
    box.classList.remove('hidden');
    function mount() {
      if (!window.turnstile || turnstileWidgetId !== null) return;
      turnstileWidgetId = window.turnstile.render(box, {
        sitekey: TURNSTILE_SITE_KEY,
        callback: function (token) { turnstileToken = String(token || ''); },
        'expired-callback': function () { turnstileToken = ''; },
        'error-callback': function () { turnstileToken = ''; }
      });
    }
    if (window.turnstile) { mount(); return; }
    window.__inmarTurnstileReady = mount;
    var script = document.createElement('script');
    script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit&onload=__inmarTurnstileReady';
    script.async = true;
    script.defer = true;
    document.head.appendChild(script);
  }

  function $(id) { return document.getElementById(id); }

  function el(tag, className, text) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined && text !== null) node.textContent = String(text);
    return node;
  }

  function icon(classes) {
    var i = document.createElement('i');
    i.className = classes;
    i.setAttribute('aria-hidden', 'true');
    return i;
  }

  function clean(value) {
    if (value === null || value === undefined) return '';
    return String(value).replace(/\s+/g, ' ').trim();
  }

  function clampQty(value) {
    var n = Math.floor(Number(value));
    if (!isFinite(n) || n < 1) n = 1;
    if (n > MAX_QTY) n = MAX_QTY;
    return n;
  }

  // ---------- Saved request list (browser only) ----------
  function loadRequest() {
    try {
      var raw = window.localStorage.getItem(STORAGE_KEY);
      var parsed = raw ? JSON.parse(raw) : [];
      if (!Array.isArray(parsed)) return [];
      return parsed.filter(function (line) {
        return line && typeof line.part_number === 'string' && clean(line.part_number);
      }).slice(0, MAX_LINES).map(function (line) {
        return {
          part_number: clean(line.part_number).slice(0, 80),
          qty: clampQty(line.qty),
          manual: line.manual === true,
          description: clean(line.description).slice(0, 200)
        };
      });
    } catch (e) {
      return [];
    }
  }

  function saveRequest() {
    clearPendingRequestId();
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(requestLines));
    } catch (e) { /* storage blocked: list still works for this visit */ }
  }

  function sameKey(a, b) { return clean(a).toLowerCase() === clean(b).toLowerCase(); }

  function addLine(partNumber, qty, manual, description) {
    var pn = clean(partNumber).slice(0, 80);
    if (!pn) return 'Type a part number or description first.';
    var existing = null;
    requestLines.forEach(function (line) { if (sameKey(line.part_number, pn)) existing = line; });
    if (existing) {
      existing.qty = clampQty(existing.qty + clampQty(qty));
    } else {
      if (requestLines.length >= MAX_LINES) return 'A request can have ' + MAX_LINES + ' parts or fewer.';
      requestLines.push({ part_number: pn, qty: clampQty(qty), manual: manual === true, description: clean(description).slice(0, 200) });
    }
    saveRequest();
    renderRequest();
    return '';
  }

  function renderRequest() {
    var list = $('request-lines');
    var empty = $('request-empty');
    list.textContent = '';
    var count = 0;
    requestLines.forEach(function (line) { count += line.qty; });
    Array.prototype.forEach.call(document.querySelectorAll('[data-request-count]'), function (n) {
      n.textContent = String(requestLines.length);
    });
    empty.hidden = requestLines.length > 0;

    requestLines.forEach(function (line, index) {
      var li = el('li', 'border rounded-2xl p-3');
      var top = el('div', 'flex items-start justify-between gap-2');
      var info = el('div', 'min-w-0');
      info.appendChild(el('div', 'font-semibold text-sm break-words', line.part_number));
      if (line.description && !sameKey(line.description, line.part_number)) {
        info.appendChild(el('div', 'text-xs text-slate-600 break-words', line.description));
      }
      if (line.manual) {
        var tag = el('div', 'text-[11px] text-slate-500 mt-0.5');
        tag.appendChild(icon('fa-solid fa-pen mr-1'));
        tag.appendChild(document.createTextNode('Typed in by you'));
        info.appendChild(tag);
      }
      var remove = el('button', 'text-xs text-slate-600 underline whitespace-nowrap', 'Remove');
      remove.type = 'button';
      remove.setAttribute('aria-label', 'Remove ' + line.part_number + ' from quote request');
      remove.addEventListener('click', function () {
        requestLines.splice(index, 1);
        saveRequest();
        renderRequest();
        renderCatalog();
      });
      top.appendChild(info);
      top.appendChild(remove);
      li.appendChild(top);

      var qtyRow = el('div', 'mt-2 flex items-center gap-2');
      var label = el('label', 'text-xs text-slate-600', 'Qty');
      var inputId = 'req-line-qty-' + index;
      label.setAttribute('for', inputId);
      var input = el('input', 'w-20 border p-1.5 rounded-xl text-sm');
      input.type = 'number';
      input.id = inputId;
      input.min = '1';
      input.max = String(MAX_QTY);
      input.step = '1';
      input.inputMode = 'numeric';
      input.value = String(line.qty);
      input.addEventListener('change', function () {
        line.qty = clampQty(input.value);
        input.value = String(line.qty);
        saveRequest();
      });
      qtyRow.appendChild(label);
      qtyRow.appendChild(input);
      li.appendChild(qtyRow);
      list.appendChild(li);
    });
  }

  // ---------- Catalog ----------
  function stockInfo(band) {
    var text = clean(band) || 'Call for availability';
    var inStock = /^in stock$/i.test(text);
    return { text: text, icon: inStock ? 'fa-solid fa-circle-check' : 'fa-solid fa-phone' };
  }

  // Compact list. parts-list holds a table on wider screens; CSS stacks each row on phones.
  function addButton(pn, desc) {
    var inList = requestLines.some(function (line) { return sameKey(line.part_number, pn); });
    var btn = el('button', 'inline-flex items-center justify-center px-3 py-1.5 text-xs font-semibold rounded-xl whitespace-nowrap ' + (inList ? 'border border-slate-900 text-slate-900 bg-white' : 'bg-sky-600 hover:bg-sky-700 text-white'));
    btn.type = 'button';
    if (inList) {
      btn.appendChild(icon('fa-solid fa-check mr-1.5'));
      btn.appendChild(document.createTextNode('Added. Add one more'));
    } else {
      btn.appendChild(icon('fa-solid fa-plus mr-1.5'));
      btn.appendChild(document.createTextNode('Add to quote request'));
    }
    btn.setAttribute('aria-label', (inList ? 'Add one more ' : 'Add to quote request: ') + pn);
    btn.addEventListener('click', function () {
      var err = addLine(pn, 1, false, desc);
      if (err) setManualMsg(err);
      renderCatalog();
      // Keep keyboard focus on the same part's button after the list redraws.
      var again = Array.prototype.filter.call($('parts-list').querySelectorAll('button[data-part]'), function (b) {
        return b.getAttribute('data-part') === pn;
      })[0];
      if (again) again.focus();
    });
    btn.setAttribute('data-part', pn);
    return btn;
  }

  function cell(label, className) {
    var td = el('td', className || '');
    if (label) td.setAttribute('data-label', label);
    return td;
  }

  function textCell(label, value, className) {
    var td = cell(label, className);
    var v = clean(value);
    td.appendChild(el('span', 'min-w-0 break-words' + (v ? '' : ' text-slate-400'), v || '—'));
    if (!v) td.lastChild.setAttribute('aria-label', 'Not listed');
    return td;
  }

  function partRow(part, showCategory) {
    var pn = clean(part.part_number);
    var desc = clean(part.web_description);
    var tr = el('tr', '');

    var pnTd = cell('', 'parts-pn font-semibold break-words');
    pnTd.appendChild(el('span', '', pn));
    tr.appendChild(pnTd);

    tr.appendChild(textCell('Description', desc));
    tr.appendChild(textCell('Fits', part.fits));
    if (showCategory) tr.appendChild(textCell('Category', part.category));
    tr.appendChild(textCell('Lead time', part.lead_time, 'whitespace-nowrap'));

    var stock = stockInfo(part.stock_band);
    var stTd = cell('Availability', 'whitespace-nowrap');
    var stWrap = el('span', 'inline-flex items-center gap-1.5 font-medium text-slate-800');
    stWrap.appendChild(icon(stock.icon));
    stWrap.appendChild(el('span', '', stock.text));
    stTd.appendChild(stWrap);
    tr.appendChild(stTd);

    var actTd = cell('', 'parts-action md:text-right');
    actTd.appendChild(addButton(pn, desc));
    tr.appendChild(actTd);
    return tr;
  }

  function partsTable(rows, showCategory) {
    var table = el('table', 'parts-table');
    table.setAttribute('aria-label', 'Spare parts');
    var thead = el('thead', '');
    var hr = el('tr', '');
    var heads = ['Part number', 'Description', 'Fits'];
    if (showCategory) heads.push('Category');
    heads.push('Lead time', 'Availability');
    heads.forEach(function (h) {
      var th = el('th', '', h);
      th.setAttribute('scope', 'col');
      hr.appendChild(th);
    });
    var thAct = el('th', '');
    thAct.setAttribute('scope', 'col');
    var sr = el('span', 'sr-only', 'Add to quote request');
    thAct.appendChild(sr);
    hr.appendChild(thAct);
    thead.appendChild(hr);
    table.appendChild(thead);
    var tbody = el('tbody', '');
    rows.forEach(function (p) { tbody.appendChild(partRow(p, showCategory)); });
    table.appendChild(tbody);
    return table;
  }

  function categoriesFromData() {
    var seen = {};
    var out = [];
    catalog.forEach(function (p) {
      var c = clean(p.category);
      if (c && !seen[c.toLowerCase()]) { seen[c.toLowerCase()] = true; out.push(c); }
    });
    out.sort(function (a, b) { return a.localeCompare(b); });
    return out;
  }

  var ALL_CATEGORIES = '__all__';

  function fillCategories() {
    var select = $('parts-category');
    var current = select.value;
    select.textContent = '';
    var placeholder = el('option', '', 'Select a category');
    placeholder.value = '';
    select.appendChild(placeholder);
    categoriesFromData().forEach(function (c) {
      var o = el('option', '', c);
      o.value = c;
      select.appendChild(o);
    });
    var all = el('option', '', 'All categories');
    all.value = ALL_CATEGORIES;
    select.appendChild(all);
    select.value = current;
  }

  function renderCatalog() {
    if (catalogState !== 'ready') return;
    var list = $('parts-list');
    var status = $('catalog-status');
    var q = clean($('parts-search').value).toLowerCase();
    var cat = $('parts-category').value;
    list.textContent = '';

    // Nothing is listed until the visitor picks a category or types a search.
    if (!cat && !q) {
      status.textContent = 'Choose a category or search by part number or description.';
      return;
    }

    var specificCategory = cat && cat !== ALL_CATEGORIES;
    var terms = q ? q.split(' ') : [];
    var shown = catalog.filter(function (p) {
      if (specificCategory && clean(p.category) !== cat) return false;
      if (!terms.length) return true;
      var hay = [p.part_number, p.web_description, p.fits, p.category].map(clean).join(' ').toLowerCase();
      return terms.every(function (t) { return hay.indexOf(t) !== -1; });
    });
    if (shown.length === 0) {
      status.textContent = 'No parts match. Try different words or another category, or type the part you need in the quote request.';
      return;
    }
    // Category is left off each row when one category is selected.
    list.appendChild(partsTable(shown, !specificCategory));
    status.textContent = 'Showing ' + shown.length + ' part' + (shown.length === 1 ? '' : 's') +
      (specificCategory ? ' in ' + cat : '') + '.';
  }

  function showUnavailable() {
    catalogState = 'unavailable';
    $('catalog-controls').classList.toggle('hidden', true);
    $('catalog-unavailable').classList.toggle('hidden', false);
    $('catalog-status').textContent = '';
    $('parts-list').textContent = '';
  }

  function loadCatalog() {
    var controller = typeof AbortController === 'function' ? new AbortController() : null;
    var timer = controller ? setTimeout(function () { controller.abort(); }, 15000) : null;
    fetch(CATALOG_URL, {
      method: 'GET',
      headers: { apikey: SUPABASE_PUBLIC_KEY, Accept: 'application/json' },
      signal: controller ? controller.signal : undefined
    }).then(function (res) {
      if (!res.ok) throw new Error('catalog unavailable');
      return res.json();
    }).then(function (rows) {
      if (timer) clearTimeout(timer);
      if (!Array.isArray(rows)) throw new Error('catalog unavailable');
      catalog = rows.filter(function (r) { return r && clean(r.part_number); });
      if (catalog.length === 0) {
        catalogState = 'empty';
        $('catalog-controls').classList.toggle('hidden', true);
        $('catalog-status').textContent = 'No parts are listed online right now. Call or email us for spare parts, or type the part you need in the quote request.';
        return;
      }
      catalogState = 'ready';
      $('catalog-controls').classList.toggle('hidden', false);
      fillCategories();
      renderCatalog();
    }).catch(function () {
      if (timer) clearTimeout(timer);
      showUnavailable();
    });
  }

  // ---------- Manual part entry ----------
  function setManualMsg(text) { $('manual-part-msg').textContent = text || ''; }

  function setupManualForm() {
    $('manual-part-form').addEventListener('submit', function (e) {
      e.preventDefault();
      var input = $('manual-part');
      var qty = $('manual-qty');
      var err = addLine(input.value, qty.value, true, '');
      if (err) { setManualMsg(err); return; }
      setManualMsg('Added “' + clean(input.value).slice(0, 80) + '” to your quote request.');
      input.value = '';
      qty.value = '1';
      renderCatalog();
      input.focus();
    });
  }

  // ---------- Submit ----------
  // Same strict check as the server. The server is still the real gate.
  function looksLikeEmail(v) {
    var s = String(v || '').trim();
    return s.length > 0 && s.length <= 254 && /^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/.test(s);
  }

  function readForm(form) {
    function v(name) { var f = form.elements[name]; return f ? clean(f.value) : ''; }
    return {
      name: v('name'),
      company: v('company'),
      email: v('email'),
      phone: v('phone'),
      vessel_model: v('vessel_model'),
      serial_number: v('serial_number'),
      tax_exempt_number: v('tax_exempt_number'),
      notes: form.elements.notes ? String(form.elements.notes.value || '').trim() : '',
      website: form.elements.website ? String(form.elements.website.value || '') : ''
    };
  }

  function mailtoLink(data) {
    var lines = ['Spare parts quote request', ''];
    requestLines.forEach(function (l) { lines.push('- ' + l.part_number + '  x ' + l.qty); });
    lines.push('');
    if (data.name) lines.push('Name: ' + data.name);
    if (data.company) lines.push('Company: ' + data.company);
    if (data.email) lines.push('Email: ' + data.email);
    if (data.phone) lines.push('Phone: ' + data.phone);
    if (data.vessel_model) lines.push('Vessel or machine model: ' + data.vessel_model);
    if (data.serial_number) lines.push('Serial number: ' + data.serial_number);
    if (data.tax_exempt_number) lines.push('Tax-exempt number: ' + data.tax_exempt_number);
    if (data.notes) lines.push('Notes: ' + data.notes);
    return 'mailto:' + CONTACT_EMAIL + '?subject=' + encodeURIComponent('Spare parts quote request') +
      '&body=' + encodeURIComponent(lines.join('\n').slice(0, 1800));
  }

  function showResult(kind, build) {
    var box = $('request-result');
    box.textContent = '';
    var wrap = el('div', 'rounded-2xl border p-4 ' + (kind === 'ok' ? 'border-slate-300 bg-slate-50' : 'border-slate-400 bg-white'));
    build(wrap);
    box.appendChild(wrap);
    box.focus();
  }

  function showSuccess() {
    showResult('ok', function (wrap) {
      var h = el('div', 'font-semibold flex items-center gap-2');
      h.appendChild(icon('fa-solid fa-circle-check'));
      h.appendChild(document.createTextNode('Thank you. Your quote request was sent.'));
      wrap.appendChild(h);
      wrap.appendChild(el('p', 'mt-2 text-slate-700', 'A person at In-Mar Systems will review it and reply with a quote, including prices and shipping.'));
    });
  }

  function showFallback(data, reason) {
    showResult('fallback', function (wrap) {
      var h = el('div', 'font-semibold flex items-center gap-2');
      h.appendChild(icon('fa-solid fa-triangle-exclamation'));
      h.appendChild(document.createTextNode('Your request could not be sent online.'));
      wrap.appendChild(h);
      wrap.appendChild(el('p', 'mt-2 text-slate-700', (reason ? reason + ' ' : '') + 'Please email or call us and we will quote your parts. Your list is still saved on this page.'));
      var mail = el('p', 'mt-2');
      mail.appendChild(icon('fa-solid fa-envelope w-5 text-slate-500'));
      var a = el('a', 'font-semibold text-sky-700 underline', 'Email ' + CONTACT_EMAIL);
      a.href = mailtoLink(data);
      mail.appendChild(a);
      mail.appendChild(document.createTextNode(' (opens an email with your list filled in)'));
      wrap.appendChild(mail);
      var phone = el('p', 'mt-1');
      phone.appendChild(icon('fa-solid fa-phone w-5 text-slate-500'));
      var t = el('a', 'font-semibold text-sky-700 underline', 'Call ' + CONTACT_PHONE);
      t.href = 'tel:' + CONTACT_PHONE_TEL;
      phone.appendChild(t);
      wrap.appendChild(phone);
    });
  }

  function showProblem(text) {
    showResult('fallback', function (wrap) {
      var h = el('div', 'font-semibold flex items-center gap-2');
      h.appendChild(icon('fa-solid fa-circle-exclamation'));
      h.appendChild(document.createTextNode(text));
      wrap.appendChild(h);
    });
  }

  function setupRequestForm() {
    var form = $('quote-request-form');
    var submit = $('req-submit');
    form.addEventListener('input', clearPendingRequestId);
    form.addEventListener('change', clearPendingRequestId);
    form.addEventListener('submit', function (e) {
      e.preventDefault();
      // Read quantities that were edited but not blurred
      var qtyChanged = false;
      Array.prototype.forEach.call($('request-lines').querySelectorAll('input[type=number]'), function (inp, i) {
        if (requestLines[i]) {
          var next = clampQty(inp.value);
          if (next !== requestLines[i].qty) {
            requestLines[i].qty = next;
            qtyChanged = true;
          }
        }
      });
      if (qtyChanged) saveRequest();

      var data = readForm(form);
      if (!data.name) { showProblem('Please type your name.'); $('req-name').focus(); return; }
      if (!data.email || !looksLikeEmail(data.email)) { showProblem('Please type a valid email address.'); $('req-email').focus(); return; }
      if (requestLines.length === 0) { showProblem('Add at least one part to your quote request.'); $('manual-part').focus(); return; }
      if (TURNSTILE_SITE_KEY && !turnstileToken) {
        showProblem('Please complete the verification check before sending.');
        return;
      }

      if (!pendingRequestId) pendingRequestId = generateRequestId();

      var body = {
        client_request_id: pendingRequestId,
        turnstile_token: turnstileToken || undefined,
        name: data.name,
        company: data.company,
        email: data.email,
        phone: data.phone,
        vessel_model: data.vessel_model,
        serial_number: data.serial_number,
        tax_exempt_number: data.tax_exempt_number,
        notes: data.notes.slice(0, 2000),
        website: data.website,
        lines: requestLines.map(function (l) {
          return { part_number: l.part_number, qty: clampQty(l.qty), manual: l.manual === true };
        })
      };

      submit.disabled = true;
      submit.textContent = 'Sending…';
      $('request-result').textContent = '';

      var controller = typeof AbortController === 'function' ? new AbortController() : null;
      var timer = controller ? setTimeout(function () { controller.abort(); }, 20000) : null;

      fetch(SUBMIT_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', apikey: SUPABASE_PUBLIC_KEY },
        body: JSON.stringify(body),
        signal: controller ? controller.signal : undefined
      }).then(function (res) {
        return res.json().catch(function () { return {}; }).then(function (payload) {
          return { ok: res.ok, status: res.status, payload: payload || {} };
        });
      }).then(function (r) {
        if (timer) clearTimeout(timer);
        resetTurnstile();
        if (r.ok && r.payload && r.payload.ok === true) {
          requestLines = [];
          saveRequest();
          renderRequest();
          renderCatalog();
          form.reset();
          showSuccess();
          return;
        }
        var reason = '';
        if (r.status === 429) reason = 'Too many requests were sent recently.';
        else if (r.status === 503 && r.payload && r.payload.paused === true) {
          reason = clean(r.payload.error || 'Website quote requests are temporarily paused.').slice(0, 200);
        } else if (r.status === 400 && r.payload && typeof r.payload.error === 'string') {
          // Server messages are plain text written for customers.
          reason = clean(r.payload.error).slice(0, 200);
        }
        showFallback(data, reason);
      }).catch(function () {
        if (timer) clearTimeout(timer);
        resetTurnstile();
        showFallback(data, '');
      }).then(function () {
        submit.disabled = false;
        submit.textContent = 'Send quote request';
      });
    });
  }

  function init() {
    if (!$('parts-list')) return;
    requestLines = loadRequest();
    renderRequest();
    setupManualForm();
    setupRequestForm();
    setupTurnstile();
    $('parts-search').addEventListener('input', renderCatalog);
    $('parts-category').addEventListener('change', renderCatalog);
    loadCatalog();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
