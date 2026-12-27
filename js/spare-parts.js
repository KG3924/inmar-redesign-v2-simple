// Spare Parts storefront (pilot) for the In-Mar site.
// Reads the public catalog view "storefront_parts" and sends quote requests to the
// "submit-web-quote-request" Edge Function. Quote only: no prices, no cart, no payment.
// All catalog and saved data is put on the page with textContent / DOM nodes, never innerHTML.

(function () {
  'use strict';

  // Public browser config (same public key the parts app ships). Never a service-role key.
  var SUPABASE_URL = 'https://tlxioipgywozonrgjvvs.supabase.co';
  var SUPABASE_PUBLIC_KEY = 'sb_publishable_UIhXT6BJLiMU_-eV13RRyA_T5b89806';
  var CATALOG_COLUMNS = 'part_number,web_description,fits,category,lead_time,stock_band,photo_on_website,photo_path';
  var CATALOG_URL = SUPABASE_URL + '/rest/v1/storefront_parts?select=' + CATALOG_COLUMNS + '&order=category.asc,part_number.asc';
  var SUBMIT_URL = SUPABASE_URL + '/functions/v1/submit-web-quote-request';

  var STORAGE_KEY = 'inmar_spare_parts_quote_request_v1';
  var MAX_LINES = 40;
  var MAX_QTY = 9999;
  var CONTACT_EMAIL = 'info@inmarsystems.com';
  var CONTACT_PHONE = '(225) 430-9111';
  var CONTACT_PHONE_TEL = '+12254309111';

  var catalog = [];
  var catalogState = 'loading'; // loading | ready | empty | unavailable
  var requestLines = [];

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

  function detail(dl, label, value) {
    var v = clean(value);
    if (!v) return;
    var row = el('div', 'flex gap-2');
    row.appendChild(el('dt', 'w-20 shrink-0 text-slate-500', label));
    row.appendChild(el('dd', 'min-w-0 break-words', v));
    dl.appendChild(row);
  }

  function partCard(part) {
    var li = el('li', 'border rounded-2xl p-4 flex flex-col');
    var pn = clean(part.part_number);

    var head = el('div', 'flex items-start justify-between gap-2');
    var title = el('div', 'min-w-0');
    title.appendChild(el('div', 'text-[11px] uppercase tracking-wider text-slate-500', 'Part number'));
    title.appendChild(el('div', 'font-semibold text-base break-words', pn));
    head.appendChild(title);
    var cat = clean(part.category);
    if (cat) head.appendChild(el('span', 'shrink-0 text-[11px] font-semibold border border-slate-300 rounded-full px-2 py-0.5 text-slate-700', cat));
    li.appendChild(head);

    var desc = clean(part.web_description);
    if (desc) li.appendChild(el('p', 'mt-2 text-sm text-slate-700 break-words', desc));

    var dl = el('dl', 'mt-3 space-y-1 text-sm');
    detail(dl, 'Fits', part.fits);
    detail(dl, 'Lead time', part.lead_time);
    li.appendChild(dl);

    var stock = stockInfo(part.stock_band);
    var stockRow = el('div', 'mt-3 text-sm font-semibold text-slate-800 flex items-center gap-1.5');
    stockRow.appendChild(icon(stock.icon));
    stockRow.appendChild(el('span', '', 'Availability: ' + stock.text));
    li.appendChild(stockRow);

    var inList = requestLines.some(function (line) { return sameKey(line.part_number, pn); });
    var btn = el('button', 'mt-4 w-full py-2.5 text-sm font-semibold rounded-2xl ' + (inList ? 'border border-slate-900 text-slate-900 bg-white' : 'bg-sky-600 hover:bg-sky-700 text-white'));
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
    });
    li.appendChild(btn);
    return li;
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

  function fillCategories() {
    var select = $('parts-category');
    var current = select.value;
    select.textContent = '';
    var all = el('option', '', 'All categories');
    all.value = '';
    select.appendChild(all);
    categoriesFromData().forEach(function (c) {
      var o = el('option', '', c);
      o.value = c;
      select.appendChild(o);
    });
    select.value = current;
  }

  function renderCatalog() {
    if (catalogState !== 'ready') return;
    var list = $('parts-list');
    var status = $('catalog-status');
    var q = clean($('parts-search').value).toLowerCase();
    var cat = $('parts-category').value;
    var terms = q ? q.split(' ') : [];
    var shown = catalog.filter(function (p) {
      if (cat && clean(p.category) !== cat) return false;
      if (!terms.length) return true;
      var hay = [p.part_number, p.web_description, p.fits, p.category].map(clean).join(' ').toLowerCase();
      return terms.every(function (t) { return hay.indexOf(t) !== -1; });
    });
    list.textContent = '';
    shown.forEach(function (p) { list.appendChild(partCard(p)); });
    if (shown.length === 0) {
      status.textContent = 'No parts match your search. Try different words, or type the part you need in the quote request.';
    } else {
      status.textContent = 'Showing ' + shown.length + ' of ' + catalog.length + ' part' + (catalog.length === 1 ? '' : 's') + '.';
    }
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
  function looksLikeEmail(v) { return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v); }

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
    form.addEventListener('submit', function (e) {
      e.preventDefault();
      // Read quantities that were edited but not blurred
      Array.prototype.forEach.call($('request-lines').querySelectorAll('input[type=number]'), function (inp, i) {
        if (requestLines[i]) requestLines[i].qty = clampQty(inp.value);
      });
      saveRequest();

      var data = readForm(form);
      if (!data.name) { showProblem('Please type your name.'); $('req-name').focus(); return; }
      if (!data.email || !looksLikeEmail(data.email)) { showProblem('Please type a valid email address.'); $('req-email').focus(); return; }
      if (requestLines.length === 0) { showProblem('Add at least one part to your quote request.'); $('manual-part').focus(); return; }

      var notes = data.notes;
      var typed = requestLines.filter(function (l) { return l.manual; });
      if (typed.length) {
        var extra = 'Parts typed in by the customer: ' + typed.map(function (l) { return l.part_number + ' x ' + l.qty; }).join('; ');
        notes = notes ? notes + '\n\n' + extra : extra;
      }

      var body = {
        name: data.name,
        company: data.company,
        email: data.email,
        phone: data.phone,
        vessel_model: data.vessel_model,
        serial_number: data.serial_number,
        tax_exempt_number: data.tax_exempt_number,
        notes: notes.slice(0, 2000),
        website: data.website,
        lines: requestLines.map(function (l) { return { part_number: l.part_number, qty: clampQty(l.qty) }; })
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
        else if (r.status === 400 && r.payload && typeof r.payload.error === 'string') {
          // Server messages are plain text written for customers.
          reason = clean(r.payload.error).slice(0, 200);
        }
        showFallback(data, reason);
      }).catch(function () {
        if (timer) clearTimeout(timer);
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
    $('parts-search').addEventListener('input', renderCatalog);
    $('parts-category').addEventListener('change', renderCatalog);
    loadCatalog();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
