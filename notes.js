/* =======================================================================
   Planning Calendar  ·  Notes
   A Google-Keep-style shared notebook bolted onto the existing calendar.

   It adds itself: index.html only has to load this file after app.js.
   The calendar markup is left exactly as it was - this script inserts a
   tab strip under the header and hides <main> while Notes is showing.

   Everything here is shared. Both logins read and write the same notes,
   through the same Apps Script backend the calendar already uses.
   ======================================================================= */
(function () {
  'use strict';

  var LS = { api: 'kd.api', session: 'kd.session', cache: 'kd.notes', queue: 'kd.notesq', tab: 'kd.tab' };

  var COLORS = [
    { k: '',       c: '#202329', n: 'Default' },
    { k: 'red',    c: '#5c2b29', n: 'Red' },
    { k: 'orange', c: '#614a19', n: 'Orange' },
    { k: 'yellow', c: '#635d19', n: 'Yellow' },
    { k: 'green',  c: '#345920', n: 'Green' },
    { k: 'teal',   c: '#16504b', n: 'Teal' },
    { k: 'blue',   c: '#2d555e', n: 'Blue' },
    { k: 'navy',   c: '#1e3a5f', n: 'Dark blue' },
    { k: 'purple', c: '#42275e', n: 'Purple' },
    { k: 'pink',   c: '#5b2245', n: 'Pink' },
    { k: 'brown',  c: '#442f19', n: 'Brown' },
    { k: 'gray',   c: '#3c3f43', n: 'Grey' }
  ];

  var SLOTS = ['10am','10:30','11am','11:30','12pm','1pm','1:30','2pm','3pm','4pm','5pm','6pm','7pm','8pm'];
  var DAYS  = ['Monday','Tuesday','Wednesday','Thursday','Friday','Saturday','Sunday'];

  var state = {
    notes: [],
    q: '',
    view: 'notes',          // notes | archive | reminders
    editing: null,
    label: '',
    loaded: false,
    timer: null
  };

  /* --------------------------- plumbing --------------------------- */

  function $(id) { return document.getElementById(id); }
  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }
  function esc(s) { return String(s == null ? '' : s); }

  function session() {
    try { return JSON.parse(localStorage.getItem(LS.session) || 'null'); } catch (e) { return null; }
  }
  function api(action, payload) {
    var url = localStorage.getItem(LS.api) ||
              ((window.KD_CONFIG && window.KD_CONFIG.API_URL &&
                window.KD_CONFIG.API_URL.indexOf('PASTE_') !== 0) ? window.KD_CONFIG.API_URL : '');
    var s = session();
    if (!url) return Promise.reject(new Error('Backend not connected'));
    if (!s || !s.token) return Promise.reject(new Error('Not signed in'));
    var body = Object.assign({ action: action, token: s.token }, payload || {});
    return fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify(body),
      redirect: 'follow'
    }).then(function (r) {
      if (!r.ok) throw new Error('Network ' + r.status);
      return r.json();
    }).then(function (j) {
      if (!j.ok) throw new Error(j.error || 'Server said no');
      return j.data;
    });
  }

  function cache(n) { try { localStorage.setItem(LS.cache, JSON.stringify(n)); } catch (e) {} }
  function cached()  { try { return JSON.parse(localStorage.getItem(LS.cache) || '[]'); } catch (e) { return []; } }
  function queue()   { try { return JSON.parse(localStorage.getItem(LS.queue) || '[]'); } catch (e) { return []; } }
  function enqueue(job) {
    var q = queue(); q.push(job);
    try { localStorage.setItem(LS.queue, JSON.stringify(q)); } catch (e) {}
  }
  function drain() {
    var q = queue();
    if (!q.length) return Promise.resolve();
    localStorage.setItem(LS.queue, '[]');
    return q.reduce(function (p, job) {
      return p.then(function () { return api(job.action, job.payload).catch(function () { enqueue(job); }); });
    }, Promise.resolve());
  }

  /* ----------------------------- styles ---------------------------- */

  function styles() {
    var css = [
      '#kdTabs{display:flex;gap:6px;padding:8px 12px 10px;border-bottom:1px solid var(--line)}',
      '#kdTabs button{flex:1;padding:9px 10px;border-radius:999px;border:1px solid var(--line);background:transparent;color:var(--muted);font-weight:600;font-size:13.5px}',
      '#kdTabs button.on{background:var(--accent-soft);color:var(--text);border-color:transparent}',
      '#notesView{padding:12px 12px 96px}',
      '.nsearch{display:flex;gap:8px;align-items:center;background:var(--surface);border:1px solid var(--line);border-radius:999px;padding:9px 14px;margin-bottom:12px}',
      '.nsearch input{flex:1;background:transparent;border:0;outline:none;font-size:14.5px}',
      '.nviews{display:flex;gap:6px;margin-bottom:12px;flex-wrap:wrap}',
      '.nviews button{padding:6px 12px;border-radius:999px;border:1px solid var(--line);background:transparent;color:var(--muted);font-size:12.5px}',
      '.nviews button.on{color:var(--text);border-color:var(--accent);background:var(--accent-soft)}',
      '.ncompose{background:var(--surface);border:1px solid var(--line);border-radius:10px;padding:13px 15px;margin-bottom:14px;color:var(--muted);display:flex;align-items:center;gap:10px;cursor:text}',
      '.ncompose b{margin-left:auto;display:flex;gap:12px;font-size:16px;color:var(--muted);font-weight:400}',
      '.ntpl{display:flex;gap:8px;margin-bottom:14px;flex-wrap:wrap}',
      '.ntpl button{padding:7px 13px;border-radius:999px;border:1px dashed var(--line);background:transparent;color:var(--muted);font-size:12.5px}',
      '.nseclabel{font-size:11px;letter-spacing:.09em;color:var(--muted);margin:4px 2px 8px;text-transform:uppercase}',
      '.ngrid{display:grid;gap:10px;align-items:start;grid-template-columns:repeat(auto-fill,minmax(230px,1fr))}',
      '@media(max-width:520px){.ngrid{grid-template-columns:1fr}}',
      '.ncard{width:100%;margin:0;border:1px solid var(--line);border-radius:10px;padding:13px 14px;background:var(--surface);cursor:pointer;position:relative;max-height:330px;overflow:hidden}',
      '.ncard:after{content:"";position:absolute;left:0;right:0;bottom:0;height:46px;pointer-events:none;background:linear-gradient(transparent,var(--cardbg,var(--surface)))}',
      '.ncard.short:after{display:none}',
      '.ncard:hover{border-color:#3a4050}',
      '.ncard h3{margin:0 0 6px;font-size:15px;line-height:1.3;font-weight:600}',
      '.ncard p{margin:0;font-size:13.5px;line-height:1.5;white-space:pre-wrap;color:var(--text);opacity:.92;word-break:break-word}',
      '.ncard .pin{position:absolute;top:8px;right:9px;font-size:13px;opacity:.55}',
      '.ncard ul{list-style:none;margin:0;padding:0}',
      '.ncard li{display:flex;gap:8px;align-items:flex-start;font-size:13.5px;line-height:1.55;padding:1px 0}',
      '.ncard li.done span{text-decoration:line-through;opacity:.5}',
      '.ncard li i{font-style:normal;opacity:.75;flex:0 0 auto}',
      '.nmeta{display:flex;gap:6px;flex-wrap:wrap;margin-top:9px}',
      '.ntag{font-size:10.5px;padding:3px 8px;border-radius:999px;background:rgba(255,255,255,.07);color:var(--muted)}',
      '.ntag.rem{background:var(--accent-soft);color:#cfe0ff}',
      '.ntag.due{background:#4a1f1f;color:#ffc9c9}',
      '.nempty{text-align:center;color:var(--muted);font-size:13.5px;padding:38px 10px}',
      /* editor */
      '.nscrim{position:fixed;inset:0;background:rgba(0,0,0,.6);z-index:60;display:none}',
      '.nscrim.on{display:block}',
      '.neditor{position:fixed;z-index:61;left:50%;top:50%;transform:translate(-50%,-50%);width:min(620px,94vw);max-height:88vh;overflow:auto;background:var(--surface);border:1px solid var(--line);border-radius:14px;padding:16px;display:none}',
      '.neditor.on{display:block}',
      '.neditor input.t,.neditor textarea{width:100%;background:transparent;border:0;outline:none;color:var(--text);resize:vertical}',
      '.neditor input.t{font-size:17px;font-weight:600;margin-bottom:8px}',
      '.neditor textarea{font-size:14.5px;line-height:1.6;min-height:160px}',
      '.nitems{list-style:none;margin:0;padding:0}',
      '.nitems li{display:flex;gap:9px;align-items:center;padding:3px 0}',
      '.nitems li input.x{flex:1;background:transparent;border:0;outline:none;color:var(--text);font-size:14.5px}',
      '.nitems li.done input.x{text-decoration:line-through;opacity:.5}',
      '.nitems li button{opacity:.5;font-size:15px;padding:2px 6px}',
      '.nrow{display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin-top:14px;padding-top:12px;border-top:1px solid var(--line)}',
      '.nrow .sp{flex:1}',
      '.nbtn{padding:8px 14px;border-radius:8px;border:1px solid var(--line);background:transparent;color:var(--text);font-size:13px}',
      '.nbtn.pri{background:var(--accent);border-color:transparent;color:#fff;font-weight:600}',
      '.nbtn.warn{color:var(--danger)}',
      '.nswatch{display:flex;gap:7px;flex-wrap:wrap;margin-top:12px}',
      '.nswatch button{width:26px;height:26px;border-radius:50%;border:2px solid transparent}',
      '.nswatch button.on{border-color:var(--text)}',
      '.nfield{margin-top:12px}',
      '.nfield label{display:block;font-size:10.5px;letter-spacing:.09em;color:var(--muted);margin-bottom:5px;text-transform:uppercase}',
      '.nfield input{width:100%;background:var(--surface-2);border:1px solid var(--line);border-radius:8px;padding:9px 11px;outline:none}',
      '.nfab{position:fixed;right:18px;bottom:22px;width:56px;height:56px;border-radius:50%;background:var(--accent);color:#fff;font-size:28px;border:0;z-index:40;box-shadow:0 8px 24px rgba(0,0,0,.45)}'
    ].join('\n');
    var s = document.createElement('style');
    s.id = 'kdNotesCss';
    s.textContent = css;
    document.head.appendChild(s);
  }

  /* ------------------------------ shell ---------------------------- */

  var elTabs, elView, elScrim, elEditor, elFab;

  function mount() {
    var app = $('app');
    if (!app || $('kdTabs')) return;
    var header = app.querySelector('header');
    var main   = app.querySelector('main');
    var fab    = $('fab');

    elTabs = el('div'); elTabs.id = 'kdTabs';
    var bN = el('button', 'on', 'Notes');
    var bC = el('button', '', 'Calendar');
    elTabs.appendChild(bN); elTabs.appendChild(bC);
    header.parentNode.insertBefore(elTabs, header.nextSibling);

    elView = el('section'); elView.id = 'notesView';
    elTabs.parentNode.insertBefore(elView, elTabs.nextSibling);

    elFab = el('button', 'nfab', '+');
    elFab.addEventListener('click', function () { open(blank('note')); });
    document.body.appendChild(elFab);

    elScrim = el('div', 'nscrim');
    elEditor = el('div', 'neditor');
    document.body.appendChild(elScrim);
    document.body.appendChild(elEditor);
    elScrim.addEventListener('click', close);

    function show(tab) {
      var notes = tab === 'notes';
      bN.className = notes ? 'on' : '';
      bC.className = notes ? '' : 'on';
      elView.style.display = notes ? '' : 'none';
      elFab.style.display  = notes ? '' : 'none';
      if (main) main.style.display = notes ? 'none' : '';
      if (fab)  fab.style.display  = notes ? 'none' : '';
      var nav = header.querySelector('.navrow'), chips = header.querySelector('.chips');
      if (nav)   nav.style.display   = notes ? 'none' : '';
      if (chips) chips.style.display = notes ? 'none' : '';
      try { localStorage.setItem(LS.tab, tab); } catch (e) {}
      if (notes) refresh();
    }
    bN.addEventListener('click', function () { show('notes'); });
    bC.addEventListener('click', function () { show('cal'); });

    render();
    show(localStorage.getItem(LS.tab) === 'cal' ? 'cal' : 'notes');
    refresh(true);

    if (state.timer) clearInterval(state.timer);
    state.timer = setInterval(function () {
      if (document.visibilityState === 'visible') refresh();
      ring();
    }, 30000);
    window.addEventListener('focus', function () { refresh(); });
    askNotify();
  }

  /* ------------------------------ data ----------------------------- */

  function refresh(force) {
    if (!state.loaded) { state.notes = cached(); state.loaded = true; render(); }
    return drain().then(function () { return api('notes'); }).then(function (d) {
      state.notes = (d && d.notes) || [];
      cache(state.notes);
      render();
      ring();
    }).catch(function () { if (force) render(); });
  }

  function blank(kind) {
    return { id: '', kind: kind || 'note', title: '', body: '', items: [],
             color: '', labels: [], pinned: false, archived: false, remindAt: '' };
  }

  function save(n) {
    var i = -1;
    for (var k = 0; k < state.notes.length; k++) if (state.notes[k].id === n.id && n.id) i = k;
    if (i >= 0) state.notes[i] = n; else state.notes.push(n);
    cache(state.notes); render();
    return api('saveNote', { note: n }).then(function (d) {
      if (!n.id && d && d.id) { n.id = d.id; cache(state.notes); }
      return refresh();
    }).catch(function () {
      if (!n.id) n.id = 'LOCAL' + Date.now();
      enqueue({ action: 'saveNote', payload: { note: n } });
      cache(state.notes); render();
    });
  }

  function remove(n) {
    state.notes = state.notes.filter(function (x) { return x.id !== n.id; });
    cache(state.notes); render();
    return api('deleteNote', { id: n.id }).catch(function () {
      enqueue({ action: 'deleteNote', payload: { id: n.id } });
    });
  }

  /* --------------------------- reminders --------------------------- */

  function askNotify() {
    try {
      if ('Notification' in window && Notification.permission === 'default') {
        document.addEventListener('click', function once() {
          document.removeEventListener('click', once);
          Notification.requestPermission();
        }, { once: true });
      }
    } catch (e) {}
  }

  var rung = {};
  function ring() {
    if (!('Notification' in window) || Notification.permission !== 'granted') return;
    var now = Date.now();
    state.notes.forEach(function (n) {
      if (!n.remindAt || n.archived || rung[n.id]) return;
      var at = new Date(n.remindAt).getTime();
      if (isNaN(at) || at > now || now - at > 36e5) return;
      rung[n.id] = true;
      try {
        new Notification(n.title || 'Reminder', {
          body: n.kind === 'list'
            ? (n.items || []).map(function (i) { return (i.done ? '✓ ' : '• ') + i.text; }).join('\n')
            : String(n.body || '').slice(0, 180),
          tag: n.id
        });
      } catch (e) {}
    });
  }

  /* --------------------------- templates --------------------------- */

  function ord(d) {
    if (d > 3 && d < 21) return d + 'th';
    return d + ({ 1: 'st', 2: 'nd', 3: 'rd' }[d % 10] || 'th');
  }
  function monthNote() {
    var now = new Date();
    var y = now.getFullYear(), m = now.getMonth();
    var days = new Date(y, m + 1, 0).getDate();
    var lines = [];
    for (var d = 1; d <= days; d++) lines.push(ord(d) + ' - ');
    var n = blank('note');
    n.title = now.toLocaleDateString('en-IN', { month: 'long' }) + ' Month';
    n.body = lines.join('\n');
    return n;
  }
  function weekNote() {
    var now = new Date();
    var mon = new Date(now); mon.setDate(now.getDate() - ((now.getDay() + 6) % 7));
    var sun = new Date(mon); sun.setDate(mon.getDate() + 6);
    var fmt = function (d) { return d.getDate() + ''; };
    var lines = [];
    DAYS.forEach(function (d, i) {
      lines.push(d);
      lines.push('');
      SLOTS.forEach(function (s) { lines.push(s + ' - '); });
      if (i < DAYS.length - 1) lines.push('');
    });
    var n = blank('note');
    n.title = 'Week plan ' + ord(+fmt(mon)) + ' to ' + ord(+fmt(sun)) + ' ' +
              sun.toLocaleDateString('en-IN', { month: 'short' }).toLowerCase();
    n.body = lines.join('\n');
    return n;
  }

  /* ----------------------------- render ---------------------------- */

  function matches(n) {
    var q = state.q.trim().toLowerCase();
    if (state.label && (n.labels || []).indexOf(state.label) < 0) return false;
    if (!q) return true;
    var hay = [n.title, n.body, (n.labels || []).join(' '),
               (n.items || []).map(function (i) { return i.text; }).join(' ')].join(' ').toLowerCase();
    return hay.indexOf(q) >= 0;
  }

  function colorOf(k) {
    for (var i = 0; i < COLORS.length; i++) if (COLORS[i].k === k) return COLORS[i].c;
    return COLORS[0].c;
  }

  function card(n) {
    var c = el('div', 'ncard');
    c.style.background = colorOf(n.color);
    c.style.setProperty('--cardbg', colorOf(n.color));
    if (n.pinned) { var p = el('div', 'pin', '📌'); c.appendChild(p); }
    if (n.title) c.appendChild(el('h3', '', n.title));

    if (n.kind === 'list') {
      var ul = el('ul');
      (n.items || []).slice(0, 12).forEach(function (it) {
        var li = el('li', it.done ? 'done' : '');
        li.appendChild(el('i', '', it.done ? '☑' : '☐'));
        li.appendChild(el('span', '', it.text));
        ul.appendChild(li);
      });
      c.appendChild(ul);
      if ((n.items || []).length > 12) {
        c.appendChild(el('p', '', '+ ' + (n.items.length - 12) + ' more'));
      }
    } else if (n.body) {
      var body = String(n.body);
      c.appendChild(el('p', '', body.length > 420 ? body.slice(0, 420) + '…' : body));
    }

    var meta = el('div', 'nmeta');
    if (n.remindAt) {
      var at = new Date(n.remindAt);
      var late = at.getTime() < Date.now();
      meta.appendChild(el('span', 'ntag ' + (late ? 'due' : 'rem'),
        '⏰ ' + at.toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })));
    }
    (n.labels || []).forEach(function (l) { meta.appendChild(el('span', 'ntag', l)); });
    if (n.updatedBy) meta.appendChild(el('span', 'ntag', n.updatedBy));
    if (meta.children.length) c.appendChild(meta);

    c.addEventListener('click', function () { open(JSON.parse(JSON.stringify(n))); });
    // The fade only belongs on a card that is actually clipped.
    setTimeout(function () {
      if (c.scrollHeight <= c.clientHeight + 2) c.className = 'ncard short';
    }, 0);
    return c;
  }

  function render() {
    if (!elView) return;
    elView.innerHTML = '';

    var search = el('div', 'nsearch');
    search.appendChild(el('span', '', '🔍'));
    var si = el('input');
    si.placeholder = 'Search notes';
    si.value = state.q;
    si.addEventListener('input', function () { state.q = si.value; paint(); });
    search.appendChild(si);
    elView.appendChild(search);

    var views = el('div', 'nviews');
    [['notes', 'Notes'], ['reminders', 'Reminders'], ['archive', 'Archive']].forEach(function (v) {
      var b = el('button', state.view === v[0] ? 'on' : '', v[1]);
      b.addEventListener('click', function () { state.view = v[0]; render(); });
      views.appendChild(b);
    });
    var labels = {};
    state.notes.forEach(function (n) { (n.labels || []).forEach(function (l) { labels[l] = 1; }); });
    Object.keys(labels).sort().forEach(function (l) {
      var b = el('button', state.label === l ? 'on' : '', '#' + l);
      b.addEventListener('click', function () { state.label = (state.label === l ? '' : l); render(); });
      views.appendChild(b);
    });
    elView.appendChild(views);

    if (state.view === 'notes') {
      var comp = el('div', 'ncompose');
      comp.appendChild(el('span', '', 'Take a note…'));
      var icons = el('b');
      var bList = el('span', '', '☑');  bList.title = 'New list';
      icons.appendChild(bList);
      comp.appendChild(icons);
      comp.addEventListener('click', function (e) {
        open(blank(e.target === bList ? 'list' : 'note'));
      });
      elView.appendChild(comp);

      var tpl = el('div', 'ntpl');
      var t1 = el('button', '', '📅 Month note');
      var t2 = el('button', '', '🗓 Week plan');
      t1.addEventListener('click', function () { open(monthNote()); });
      t2.addEventListener('click', function () { open(weekNote()); });
      tpl.appendChild(t1); tpl.appendChild(t2);
      elView.appendChild(tpl);
    }

    var host = el('div');
    host.id = 'kdNoteHost';
    elView.appendChild(host);
    paint();
  }

  function paint() {
    var host = $('kdNoteHost');
    if (!host) return;
    host.innerHTML = '';

    var list = state.notes.filter(matches).filter(function (n) {
      if (state.view === 'archive')   return !!n.archived;
      if (state.view === 'reminders') return !n.archived && !!n.remindAt;
      return !n.archived;
    });

    list.sort(function (a, b) {
      if (!!b.pinned !== !!a.pinned) return b.pinned ? 1 : -1;
      return String(b.updatedAt || '').localeCompare(String(a.updatedAt || ''));
    });

    if (!list.length) {
      host.appendChild(el('div', 'nempty',
        state.q ? 'Nothing matches “' + state.q + '”.'
                : state.view === 'archive' ? 'Nothing archived.'
                : state.view === 'reminders' ? 'No reminders set.'
                : 'No notes yet. Tap + to write one.'));
      return;
    }

    var pinned = list.filter(function (n) { return n.pinned; });
    var rest   = list.filter(function (n) { return !n.pinned; });

    function section(label, arr) {
      if (!arr.length) return;
      if (label) host.appendChild(el('div', 'nseclabel', label));
      var g = el('div', 'ngrid');
      arr.forEach(function (n) { g.appendChild(card(n)); });
      host.appendChild(g);
    }
    if (pinned.length && rest.length) { section('Pinned', pinned); section('Others', rest); }
    else { section('', pinned.concat(rest)); }
  }

  /* ----------------------------- editor ---------------------------- */

  function close() {
    elScrim.className = 'nscrim';
    elEditor.className = 'neditor';
    elEditor.innerHTML = '';
    state.editing = null;
  }

  function open(n) {
    state.editing = n;
    elEditor.innerHTML = '';

    var title = el('input', 't');
    title.placeholder = 'Title';
    title.value = esc(n.title);
    elEditor.appendChild(title);

    var body, itemsUl;
    if (n.kind === 'list') {
      itemsUl = el('ul', 'nitems');
      var draw = function () {
        itemsUl.innerHTML = '';
        (n.items || []).forEach(function (it, idx) {
          var li = el('li', it.done ? 'done' : '');
          var box = el('button', '', it.done ? '☑' : '☐');
          box.addEventListener('click', function () { it.done = !it.done; draw(); });
          var tx = el('input', 'x');
          tx.value = it.text;
          tx.addEventListener('input', function () { it.text = tx.value; });
          tx.addEventListener('keydown', function (e) {
            if (e.key === 'Enter') {
              e.preventDefault();
              n.items.splice(idx + 1, 0, { text: '', done: false });
              draw();
              var next = itemsUl.children[idx + 1];
              if (next) next.querySelector('input.x').focus();
            }
          });
          var del = el('button', '', '×');
          del.addEventListener('click', function () { n.items.splice(idx, 1); draw(); });
          li.appendChild(box); li.appendChild(tx); li.appendChild(del);
          itemsUl.appendChild(li);
        });
        var add = el('button', 'nbtn', '+ Add item');
        add.addEventListener('click', function () {
          n.items = n.items || [];
          n.items.push({ text: '', done: false });
          draw();
          var last = itemsUl.children[n.items.length - 1];
          if (last) last.querySelector('input.x').focus();
        });
        itemsUl.appendChild(add);
      };
      if (!n.items || !n.items.length) n.items = [{ text: '', done: false }];
      draw();
      elEditor.appendChild(itemsUl);
    } else {
      body = el('textarea');
      body.placeholder = 'Take a note…';
      body.value = esc(n.body);
      elEditor.appendChild(body);
    }

    var sw = el('div', 'nswatch');
    COLORS.forEach(function (c) {
      var b = el('button', n.color === c.k ? 'on' : '');
      b.style.background = c.c;
      b.title = c.n;
      b.addEventListener('click', function () {
        n.color = c.k;
        [].forEach.call(sw.children, function (x) { x.className = ''; });
        b.className = 'on';
        elEditor.style.background = c.c;
      });
      sw.appendChild(b);
    });
    elEditor.appendChild(sw);
    elEditor.style.background = colorOf(n.color);

    var fR = el('div', 'nfield');
    fR.appendChild(el('label', '', 'Remind me'));
    var rin = el('input'); rin.type = 'datetime-local';
    if (n.remindAt) {
      var d = new Date(n.remindAt);
      if (!isNaN(d.getTime())) {
        var p = function (x) { return x < 10 ? '0' + x : x; };
        rin.value = d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) +
                    'T' + p(d.getHours()) + ':' + p(d.getMinutes());
      }
    }
    fR.appendChild(rin);
    elEditor.appendChild(fR);

    var fL = el('div', 'nfield');
    fL.appendChild(el('label', '', 'Labels (comma separated)'));
    var lin = el('input');
    lin.value = (n.labels || []).join(', ');
    fL.appendChild(lin);
    elEditor.appendChild(fL);

    var row = el('div', 'nrow');
    var pin = el('button', 'nbtn', n.pinned ? '📌 Pinned' : '📌 Pin');
    pin.addEventListener('click', function () {
      n.pinned = !n.pinned;
      pin.textContent = n.pinned ? '📌 Pinned' : '📌 Pin';
    });
    var arc = el('button', 'nbtn', n.archived ? 'Unarchive' : 'Archive');
    arc.addEventListener('click', function () { n.archived = !n.archived; commit(); });
    row.appendChild(pin);
    row.appendChild(arc);
    if (n.id) {
      var del = el('button', 'nbtn warn', 'Delete');
      del.addEventListener('click', function () {
        if (window.confirm('Delete this note? It goes for both of you.')) { remove(n); close(); }
      });
      row.appendChild(del);
    }
    row.appendChild(el('div', 'sp'));
    var cancel = el('button', 'nbtn', 'Close');
    cancel.addEventListener('click', close);
    var ok = el('button', 'nbtn pri', 'Save');
    ok.addEventListener('click', commit);
    row.appendChild(cancel); row.appendChild(ok);
    elEditor.appendChild(row);

    function commit() {
      n.title = title.value;
      if (n.kind === 'list') {
        n.items = (n.items || []).filter(function (i) { return String(i.text || '').trim(); });
      } else {
        n.body = body.value;
      }
      n.remindAt = rin.value ? new Date(rin.value).toISOString() : '';
      n.labels = lin.value.split(',').map(function (s) { return s.trim(); })
                          .filter(function (s) { return s; });
      var empty = !String(n.title).trim() &&
                  (n.kind === 'list' ? !(n.items || []).length : !String(n.body).trim());
      if (empty) { close(); return; }
      save(n);
      close();
    }

    elScrim.className = 'nscrim on';
    elEditor.className = 'neditor on';
    (n.title || n.kind === 'list' ? title : title).focus();
  }

  /* ------------------------------ boot ----------------------------- */

  function boot() {
    styles();
    var tries = 0;
    var t = setInterval(function () {
      tries++;
      var app = $('app');
      if (app && !app.classList.contains('hide')) { clearInterval(t); mount(); }
      else if (tries > 600) clearInterval(t);     // still on the sign-in screen
    }, 500);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
