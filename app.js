/* =======================================================================
   Kanik – Deepa Calendar  ·  front end
   ======================================================================= */
(function () {
  'use strict';

  var CFG = window.KD_CONFIG || {};
  var API = localStorage.getItem('kd.api') ||
            ((CFG.API_URL && CFG.API_URL.indexOf('PASTE_') !== 0) ? CFG.API_URL : '');
  var LS = {
    session: 'kd.session',
    cache:   'kd.cache',
    queue:   'kd.queue'
  };

  var state = {
    me: null,
    token: null,
    events: [],
    view: new Date(),
    selected: ymd(new Date()),
    filter: 'all',
    editing: null,
    pendingUploads: [],
    recorder: null,
    recChunks: [],
    recBlob: null,
    recTimer: null,
    recSeconds: 0,
    mode: 'cal'
  };

  /* ------------------------- helpers ------------------------- */
  function $(id){ return document.getElementById(id); }
  function pad(n){ return n < 10 ? '0' + n : '' + n; }
  function ymd(d){ return d.getFullYear() + '-' + pad(d.getMonth()+1) + '-' + pad(d.getDate()); }
  function parseYmd(s){ var p = String(s).split('-'); return new Date(+p[0], +p[1]-1, +p[2]); }
  function monthName(d){
    return d.toLocaleDateString('en-IN', { month:'long', year:'numeric' });
  }
  function prettyDate(s){
    var d = parseYmd(s);
    return d.toLocaleDateString('en-IN', { weekday:'long', day:'numeric', month:'short' });
  }
  function esc(s){
    return String(s == null ? '' : s).replace(/[&<>"']/g, function(c){
      return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c];
    });
  }
  function toast(msg, ms){
    var t = $('toast'); t.textContent = msg; t.classList.add('on');
    clearTimeout(t._t); t._t = setTimeout(function(){ t.classList.remove('on'); }, ms || 2200);
  }
  function setSync(cls){
    var d = $('syncDot'); d.className = 'syncdot' + (cls ? ' ' + cls : '');
  }
  function personColor(f){
    return f === 'kanik' ? 'var(--kanik)' : f === 'deepa' ? 'var(--deepa)' : 'var(--both)';
  }
  function personLabel(f){
    return f === 'kanik' ? 'Kanik Singh' : f === 'deepa' ? 'Deepa' : 'Both';
  }

  /* ------------------------- API ------------------------- */
  function api(action, payload) {
    if (!API) return Promise.reject(new Error('Connect the backend URL first'));
    var body = Object.assign({ action: action, token: state.token }, payload || {});
    return fetch(API, {
      method: 'POST',
      // text/plain keeps this a "simple request" — no CORS preflight against Apps Script
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify(body),
      redirect: 'follow'
    }).then(function (r) {
      if (!r.ok) throw new Error('Network ' + r.status);
      return r.json();
    }).then(function (j) {
      if (!j.ok) throw new Error(j.error || 'Request failed');
      return j.data;
    });
  }

  /* ------------------------- session ------------------------- */
  function saveSession(s){ localStorage.setItem(LS.session, JSON.stringify(s)); }
  function loadSession(){
    try { return JSON.parse(localStorage.getItem(LS.session) || 'null'); } catch(e){ return null; }
  }

  function doLogin() {
    var u = $('lu').value.trim().toLowerCase();
    var p = $('lp').value.trim();
    if (!u || !p) { msg('lmsg','Enter username and PIN','bad'); return; }
    msg('lmsg','Signing in…','');
    api('login', { username: u, pin: p }).then(function (d) {
      state.token = d.token; state.me = d;
      saveSession(d);
      msg('lmsg','','');
      startApp();
    }).catch(function (e) {
      msg('lmsg', e.message, 'bad');
    });
  }

  function msg(id, text, cls){
    var el = $(id); el.textContent = text; el.className = 'msg' + (cls ? ' ' + cls : '');
  }

  function signOut(){
    localStorage.removeItem(LS.session);
    location.reload();
  }

  /* ------------------------- cache & queue ------------------------- */
  function cacheEvents(evs){
    try { localStorage.setItem(LS.cache, JSON.stringify({ at: Date.now(), events: evs })); } catch(e){}
  }
  function readCache(){
    try {
      var c = JSON.parse(localStorage.getItem(LS.cache) || 'null');
      return c && c.events ? c.events : [];
    } catch(e){ return []; }
  }
  function readQueue(){
    try { return JSON.parse(localStorage.getItem(LS.queue) || '[]'); } catch(e){ return []; }
  }
  function writeQueue(q){ localStorage.setItem(LS.queue, JSON.stringify(q)); }
  function enqueue(item){
    var q = readQueue(); q.push(item); writeQueue(q);
  }
  function flushQueue(){
    var q = readQueue();
    if (!q.length) return Promise.resolve();
    var next = q[0];
    return api(next.action, next.payload).then(function(){
      q.shift(); writeQueue(q);
      return flushQueue();
    }).catch(function(){ /* stay queued */ });
  }

  /* ------------------------- load ------------------------- */
  function refresh(quiet){
    if (!quiet) setSync('busy');
    return flushQueue().then(function(){
      return api('list', {});
    }).then(function (d) {
      state.events = d.events || [];
      cacheEvents(state.events);
      setSync('');
      render();
    }).catch(function (e) {
      setSync('off');
      if (!state.events.length) { state.events = readCache(); render(); }
      if (!quiet) toast(e.message);
    });
  }

  /* ------------------------- filtering ------------------------- */
  function visible(ev){
    if (state.filter === 'all') return true;
    if (state.filter === 'open') return ev.status !== 'Done' && ev.status !== 'Cancelled';
    if (state.filter === 'both') return ev.forWhom === 'both';
    return ev.forWhom === state.filter || ev.forWhom === 'both';
  }
  function eventsOn(dateStr){
    return state.events.filter(function(e){ return e.date === dateStr && visible(e); });
  }

  /* ------------------------- render ------------------------- */
  function render(){
    if (state.mode === 'cal'){
      $('calWrap').classList.remove('hide'); $('agendaWrap').classList.add('hide');
      renderMonth(); renderDay();
    } else {
      $('calWrap').classList.add('hide'); $('agendaWrap').classList.remove('hide');
      renderAgenda();
    }
  }

  function renderMonth(){
    var v = state.view;
    $('monthTitle').textContent = monthName(v);

    var first = new Date(v.getFullYear(), v.getMonth(), 1);
    var startOffset = (first.getDay() + 6) % 7; // Monday-first
    var start = new Date(first); start.setDate(1 - startOffset);

    var html = '', todayStr = ymd(new Date());
    for (var i = 0; i < 42; i++){
      var d = new Date(start); d.setDate(start.getDate() + i);
      var ds = ymd(d);
      var out = d.getMonth() !== v.getMonth();
      var evs = eventsOn(ds);

      var dots = '';
      var kinds = { kanik:0, deepa:0, both:0 };
      evs.forEach(function(e){ kinds[e.forWhom] = (kinds[e.forWhom]||0) + 1; });
      ['kanik','deepa','both'].forEach(function(k){
        if (kinds[k]) dots += '<i style="background:' + personColor(k) + '"></i>';
      });

      html += '<button class="cell' + (out ? ' out' : '') +
        (ds === todayStr ? ' today' : '') +
        (ds === state.selected ? ' sel' : '') + '" data-d="' + ds + '">' +
        '<span class="n">' + d.getDate() + '</span>' +
        (dots ? '<span class="dots">' + dots + '</span>' : '') +
        '</button>';
    }
    $('grid').innerHTML = html;

    Array.prototype.forEach.call($('grid').querySelectorAll('.cell'), function(c){
      c.addEventListener('click', function(){
        state.selected = c.getAttribute('data-d');
        var d = parseYmd(state.selected);
        if (d.getMonth() !== state.view.getMonth()) state.view = d;
        render();
      });
    });
  }

  function eventCard(e){
    var time = e.allDay ? 'All day' :
      (e.startTime || '') + (e.endTime ? '<br>' + e.endTime : '');
    var atts = (e.attachments || []).map(function(a){
      var icon = a.kind === 'voice' ? '🎙' : a.kind === 'image' ? '🖼' : '📎';
      return '<a class="att" href="' + esc(a.url) + '" target="_blank" rel="noopener">' +
             icon + '<b>' + esc(a.name) + '</b></a>';
    }).join('');

    var meta = [];
    meta.push('<span>' + esc(personLabel(e.forWhom)) + '</span>');
    if (e.location) meta.push('<span>📍 ' + esc(e.location) + '</span>');
    if (e.withWhom) meta.push('<span>👤 ' + esc(e.withWhom) + '</span>');

    var tags = '<span class="tag">' + esc(e.category) + '</span>';
    if (e.priority && e.priority !== 'Normal') tags += '<span class="tag p-' + esc(e.priority) + '">' + esc(e.priority) + '</span>';
    if (e.status && e.status !== 'Planned') tags += '<span class="tag s-' + esc(e.status) + '">' + esc(e.status) + '</span>';
    tags += '<span class="tag">by ' + esc(e.updatedBy || e.createdBy) + '</span>';

    return '<div class="ev" data-id="' + esc(e.id) + '" style="border-left-color:' + personColor(e.forWhom) + '">' +
      '<div class="time">' + time + '</div>' +
      '<div class="body">' +
        '<h3>' + esc(e.title) + '</h3>' +
        '<div class="meta">' + meta.join('') + '</div>' +
        (e.notes ? '<div class="notes">' + esc(e.notes) + '</div>' : '') +
        (atts ? '<div class="attachrow">' + atts + '</div>' : '') +
        '<div class="tags">' + tags + '</div>' +
      '</div></div>';
  }

  function wireCards(container){
    Array.prototype.forEach.call(container.querySelectorAll('.ev'), function(card){
      card.addEventListener('click', function(ev){
        if (ev.target.closest('a')) return; // let attachment links open
        var id = card.getAttribute('data-id');
        var e = state.events.filter(function(x){ return x.id === id; })[0];
        if (e) openSheet(e);
      });
    });
  }

  function renderDay(){
    $('dayTitle').textContent = prettyDate(state.selected);
    var evs = eventsOn(state.selected);
    $('dayCount').textContent = evs.length ? evs.length + (evs.length === 1 ? ' item' : ' items') : '';
    $('dayList').innerHTML = evs.length
      ? evs.map(eventCard).join('')
      : '<div class="empty">Nothing planned.<br>Tap + to add something.</div>';
    wireCards($('dayList'));
  }

  function renderAgenda(){
    var today = new Date(), out = [];
    for (var i = 0; i < 14; i++){
      var d = new Date(today); d.setDate(today.getDate() + i);
      var ds = ymd(d);
      var evs = eventsOn(ds);
      if (!evs.length) continue;
      out.push('<div class="dayhead"><h2>' + prettyDate(ds) + '</h2><span>' + evs.length + '</span></div>' +
               evs.map(eventCard).join(''));
    }
    $('agendaList').innerHTML = out.length ? out.join('') :
      '<div class="empty">Nothing in the next 14 days.</div>';
    wireCards($('agendaList'));

    api('log', {}).then(function(d){
      $('logList').innerHTML = (d.rows || []).slice(0, 25).map(function(r){
        var t = new Date(r.timestamp);
        return '<div class="logrow"><b>' + esc(r.user) + '</b> ' + esc(r.action) +
               (r.detail ? ' — ' + esc(r.detail) : '') +
               ' <span style="opacity:.6">· ' + t.toLocaleString('en-IN', {day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'}) + '</span></div>';
      }).join('') || '<div class="empty">No activity yet.</div>';
    }).catch(function(){
      $('logList').innerHTML = '<div class="empty">Activity unavailable offline.</div>';
    });
  }

  /* ------------------------- editor ------------------------- */
  function openSheet(ev){
    state.editing = ev || null;
    state.pendingUploads = [];
    state.recBlob = null;
    resetRecorderUI();

    $('sheetTitle').textContent = ev ? 'Edit plan' : 'New plan';
    $('delRow').classList.toggle('hide', !ev);

    $('fTitle').value   = ev ? ev.title : '';
    $('fDate').value    = ev ? ev.date : state.selected;
    $('fCat').value     = ev ? ev.category : 'Meeting';
    $('fAllDay').checked= ev ? !!ev.allDay : false;
    $('fStart').value   = ev ? (ev.startTime || '') : '10:00';
    $('fEnd').value     = ev ? (ev.endTime || '') : '11:00';
    $('fPri').value     = ev ? ev.priority : 'Normal';
    $('fStatus').value  = ev ? ev.status : 'Planned';
    $('fLoc').value     = ev ? ev.location : '';
    $('fWith').value    = ev ? ev.withWhom : '';
    $('fNotes').value   = ev ? ev.notes : '';
    $('fRemind').value  = ev ? String(ev.reminderMins || 30) : '30';
    $('fFiles').value   = '';
    $('pendingList').innerHTML = '';
    msg('smsg','','');

    setSegFor(ev ? ev.forWhom : 'both');
    toggleTimeRow();

    var existing = (ev && ev.attachments) ? ev.attachments : [];
    $('existingList').innerHTML = existing.map(function(a){
      var icon = a.kind === 'voice' ? '🎙' : a.kind === 'image' ? '🖼' : '📎';
      return '<a class="att" href="' + esc(a.url) + '" target="_blank" rel="noopener">' +
             icon + '<b>' + esc(a.name) + '</b></a>';
    }).join('');

    $('scrim').classList.add('on');
    $('sheet').classList.add('on');
  }

  function closeSheet(){
    stopRecording(true);
    $('scrim').classList.remove('on');
    $('sheet').classList.remove('on');
    state.editing = null;
  }

  function setSegFor(v){
    Array.prototype.forEach.call($('segFor').children, function(b){
      b.classList.toggle('on', b.getAttribute('data-v') === v);
    });
  }
  function getSegFor(){
    var on = $('segFor').querySelector('.on');
    return on ? on.getAttribute('data-v') : 'both';
  }
  function toggleTimeRow(){
    $('timeRow').classList.toggle('hide', $('fAllDay').checked);
  }

  function saveEvent(){
    var title = $('fTitle').value.trim();
    if (!title) { msg('smsg','Give it a title','bad'); return; }

    msg('smsg','Saving…','');
    $('btnSave').disabled = true;

    uploadAll().then(function(newAtts){
      var existing = (state.editing && state.editing.attachments) ? state.editing.attachments : [];
      var ev = {
        id: state.editing ? state.editing.id : '',
        title: title,
        forWhom: getSegFor(),
        date: $('fDate').value || state.selected,
        allDay: $('fAllDay').checked,
        startTime: $('fStart').value,
        endTime: $('fEnd').value,
        category: $('fCat').value,
        priority: $('fPri').value,
        status: $('fStatus').value,
        location: $('fLoc').value.trim(),
        withWhom: $('fWith').value.trim(),
        notes: $('fNotes').value,
        reminderMins: $('fRemind').value,
        attachments: existing.concat(newAtts)
      };
      return api('save', { event: ev }).then(function(){
        closeSheet(); toast('Saved'); refresh(true);
      }).catch(function(e){
        // offline — queue it and show it locally
        enqueue({ action:'save', payload:{ event: ev } });
        if (!ev.id) ev.id = 'LOCAL' + Date.now();
        ev.createdBy = state.me.name; ev.updatedBy = state.me.name;
        state.events = state.events.filter(function(x){ return x.id !== ev.id; }).concat(ev);
        cacheEvents(state.events);
        closeSheet(); render();
        toast('Saved offline — will sync');
      });
    }).catch(function(e){
      msg('smsg', e.message, 'bad');
    }).then(function(){
      $('btnSave').disabled = false;
    });
  }

  function deleteEvent(){
    if (!state.editing) return;
    if (!confirm('Delete "' + state.editing.title + '"?')) return;
    var id = state.editing.id;
    api('delete', { id: id }).then(function(){
      state.events = state.events.filter(function(x){ return x.id !== id; });
      cacheEvents(state.events);
      closeSheet(); render(); toast('Deleted');
    }).catch(function(e){ msg('smsg', e.message, 'bad'); });
  }

  /* ------------------------- uploads ------------------------- */
  function fileToBase64(file){
    return new Promise(function(res, rej){
      var fr = new FileReader();
      fr.onload = function(){
        var s = String(fr.result);
        res(s.substring(s.indexOf(',') + 1));
      };
      fr.onerror = rej;
      fr.readAsDataURL(file);
    });
  }

  function uploadOne(file, kind){
    return fileToBase64(file).then(function(b64){
      return api('upload', {
        filename: file.name || ('note-' + Date.now()),
        mimeType: file.type || 'application/octet-stream',
        dataBase64: b64,
        kind: kind || '',
        eventId: state.editing ? state.editing.id : ''
      });
    });
  }

  function uploadAll(){
    var jobs = [];
    if (state.recBlob){
      var ext = (state.recBlob.type.indexOf('mp4') > -1) ? 'm4a' : 'webm';
      var vf = new File([state.recBlob], 'voice-' + Date.now() + '.' + ext, { type: state.recBlob.type });
      jobs.push(uploadOne(vf, 'voice'));
    }
    state.pendingUploads.forEach(function(f){ jobs.push(uploadOne(f, '')); });
    if (!jobs.length) return Promise.resolve([]);
    msg('smsg','Uploading ' + jobs.length + ' attachment' + (jobs.length>1?'s':'') + '…','');
    return Promise.all(jobs);
  }

  function renderPending(){
    $('pendingList').innerHTML = state.pendingUploads.map(function(f, i){
      return '<div class="pending">📎<b>' + esc(f.name) + '</b>' +
             '<span style="color:var(--muted)">' + Math.max(1, Math.round(f.size/1024)) + ' KB</span>' +
             '<button data-i="' + i + '">×</button></div>';
    }).join('');
    Array.prototype.forEach.call($('pendingList').querySelectorAll('button'), function(b){
      b.addEventListener('click', function(){
        state.pendingUploads.splice(+b.getAttribute('data-i'), 1);
        renderPending();
      });
    });
  }

  /* ------------------------- recorder ------------------------- */
  function resetRecorderUI(){
    $('rec').classList.remove('on');
    $('recLabel').textContent = 'Tap to record';
    $('recHint').textContent = 'Hold a thought instead of typing it';
    $('recPreview').classList.add('hide');
    $('recPreview').removeAttribute('src');
    clearInterval(state.recTimer);
    state.recSeconds = 0;
  }

  function startRecording(){
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia){
      toast('Recording not supported here'); return;
    }
    navigator.mediaDevices.getUserMedia({ audio: true }).then(function(stream){
      var mime = '';
      ['audio/webm;codecs=opus','audio/webm','audio/mp4'].some(function(m){
        if (window.MediaRecorder && MediaRecorder.isTypeSupported(m)) { mime = m; return true; }
        return false;
      });
      var mr = mime ? new MediaRecorder(stream, { mimeType: mime }) : new MediaRecorder(stream);
      state.recorder = mr; state.recChunks = [];

      mr.ondataavailable = function(e){ if (e.data && e.data.size) state.recChunks.push(e.data); };
      mr.onstop = function(){
        stream.getTracks().forEach(function(t){ t.stop(); });
        if (!state.recChunks.length) { resetRecorderUI(); return; }
        state.recBlob = new Blob(state.recChunks, { type: mr.mimeType || 'audio/webm' });
        var url = URL.createObjectURL(state.recBlob);
        $('recPreview').src = url;
        $('recPreview').classList.remove('hide');
        $('rec').classList.remove('on');
        $('recLabel').textContent = 'Voice note ready (' + state.recSeconds + 's)';
        $('recHint').textContent = 'Tap mic to record again';
        clearInterval(state.recTimer);
      };

      mr.start();
      $('rec').classList.add('on');
      $('recLabel').textContent = 'Recording… 0s';
      $('recHint').textContent = 'Tap again to stop';
      state.recSeconds = 0;
      state.recTimer = setInterval(function(){
        state.recSeconds++;
        $('recLabel').textContent = 'Recording… ' + state.recSeconds + 's';
        if (state.recSeconds >= 300) stopRecording();
      }, 1000);
    }).catch(function(){
      toast('Microphone permission denied');
    });
  }

  function stopRecording(silent){
    if (state.recorder && state.recorder.state === 'recording'){
      if (silent) state.recorder.onstop = null;
      state.recorder.stop();
    }
    clearInterval(state.recTimer);
    state.recorder = null;
  }

  /* ------------------------- boot ------------------------- */
  function startApp(){
    $('login').classList.add('hide');
    $('app').classList.remove('hide');
    $('meName').textContent = state.me.name;
    $('meRole').textContent = state.me.role + ' · signed in';
    state.events = readCache();
    render();
    refresh();

    setInterval(function(){
      if (document.visibilityState === 'visible') refresh(true);
    }, (CFG.POLL_SECONDS || 25) * 1000);

    document.addEventListener('visibilitychange', function(){
      if (document.visibilityState === 'visible') refresh(true);
    });
    window.addEventListener('online', function(){ setSync('busy'); refresh(true); });
    window.addEventListener('offline', function(){ setSync('off'); });
  }

  function wire(){
    if (!API) $('setupBox').classList.remove('hide');

    $('btnApi').addEventListener('click', function(){
      var v = $('fApi').value.trim();
      if (!/^https:\/\/script\.google\.com\/macros\/s\/.+\/exec/.test(v)){
        msg('lmsg','That should be a script.google.com /exec URL','bad'); return;
      }
      localStorage.setItem('kd.api', v);
      API = v;
      api('ping', {}).then(function(){
        $('setupBox').classList.add('hide');
        msg('lmsg','Connected. Now sign in.','good');
      }).catch(function(e){
        msg('lmsg','Could not reach that URL: ' + e.message,'bad');
      });
    });

    $('loginBtn').addEventListener('click', doLogin);
    $('lp').addEventListener('keydown', function(e){ if (e.key === 'Enter') doLogin(); });

    $('btnOut').addEventListener('click', function(){ if (confirm('Sign out?')) signOut(); });
    $('btnRefresh').addEventListener('click', function(){ refresh(); });
    $('btnAgenda').addEventListener('click', function(){
      state.mode = state.mode === 'cal' ? 'agenda' : 'cal'; render();
    });

    $('prevM').addEventListener('click', function(){
      state.view = new Date(state.view.getFullYear(), state.view.getMonth() - 1, 1); render();
    });
    $('nextM').addEventListener('click', function(){
      state.view = new Date(state.view.getFullYear(), state.view.getMonth() + 1, 1); render();
    });
    $('btnToday').addEventListener('click', function(){
      state.view = new Date(); state.selected = ymd(new Date()); state.mode = 'cal'; render();
    });

    Array.prototype.forEach.call($('filterChips').children, function(c){
      c.addEventListener('click', function(){
        Array.prototype.forEach.call($('filterChips').children, function(x){ x.classList.remove('on'); });
        c.classList.add('on');
        state.filter = c.getAttribute('data-f');
        render();
      });
    });

    $('fab').addEventListener('click', function(){ openSheet(null); });
    $('scrim').addEventListener('click', closeSheet);
    $('btnCancel').addEventListener('click', closeSheet);
    $('btnSave').addEventListener('click', saveEvent);
    $('btnDelete').addEventListener('click', deleteEvent);

    Array.prototype.forEach.call($('segFor').children, function(b){
      b.addEventListener('click', function(){ setSegFor(b.getAttribute('data-v')); });
    });
    $('fAllDay').addEventListener('change', toggleTimeRow);

    $('micBtn').addEventListener('click', function(){
      if (state.recorder && state.recorder.state === 'recording') stopRecording();
      else startRecording();
    });

    $('fFiles').addEventListener('change', function(e){
      Array.prototype.forEach.call(e.target.files, function(f){
        if (f.size > 25 * 1024 * 1024) { toast(f.name + ' is over 25 MB'); return; }
        state.pendingUploads.push(f);
      });
      e.target.value = '';
      renderPending();
    });

    // keyboard shortcut on desktop
    document.addEventListener('keydown', function(e){
      if (e.key === 'Escape') closeSheet();
      if (e.key === 'n' && !/input|textarea|select/i.test((e.target.tagName||'')) && state.me) openSheet(null);
    });
  }

  /* ------------------------- service worker / updates ------------------------- */
  function initSW(){
    if (!('serviceWorker' in navigator)) return;
    navigator.serviceWorker.register('./sw.js').then(function(reg){
      window.__kdReg = reg;
      if (reg.waiting && navigator.serviceWorker.controller) showUpdateBanner();
      setInterval(function(){ reg.update(); }, 60 * 60 * 1000);
      reg.addEventListener('updatefound', function(){
        var nw = reg.installing;
        if (!nw) return;
        nw.addEventListener('statechange', function(){
          if (nw.state === 'installed' && navigator.serviceWorker.controller) showUpdateBanner();
        });
      });
    }).catch(function(){});
  }

  function showUpdateBanner(){
    if (document.getElementById('updBanner')) return;
    var b = document.createElement('div');
    b.className = 'banner'; b.id = 'updBanner';
    b.innerHTML = '<span style="flex:1">A new version of the app is ready.</span><button>Update now</button>';
    b.querySelector('button').addEventListener('click', function(){
      var reg = window.__kdReg;
      if (reg && reg.waiting) reg.waiting.postMessage({ type:'SKIP_WAITING' });
      setTimeout(function(){ location.reload(); }, 300);
    });
    document.body.appendChild(b);
  }

  navigator.serviceWorker && navigator.serviceWorker.addEventListener('controllerchange', function(){
    if (!window.__kdReloaded) { window.__kdReloaded = true; location.reload(); }
  });

  /* ------------------------- APK version check ------------------------- */
  function checkApkVersion(){
    var m = /KDCalApp\/([0-9.]+)/.exec(navigator.userAgent || '');
    if (!m) return;                       // running in a browser, not the APK
    var installed = m[1];
    fetch('./version.json?t=' + Date.now()).then(function(r){ return r.json(); }).then(function(v){
      if (!v.apk || v.apk === installed) return;
      var b = document.createElement('div');
      b.className = 'banner';
      b.innerHTML = '<span style="flex:1">New app version ' + esc(v.apk) + ' available.</span>' +
                    '<button>Download</button>';
      b.querySelector('button').addEventListener('click', function(){
        window.open(v.apkUrl, '_blank');
      });
      document.body.appendChild(b);
    }).catch(function(){});
  }

  /* ------------------------- go ------------------------- */
  wire();
  initSW();
  checkApkVersion();

  var s = loadSession();
  if (s && s.token){
    state.me = s; state.token = s.token;
    startApp();
  }
})();
