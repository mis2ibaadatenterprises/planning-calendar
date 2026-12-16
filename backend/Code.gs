/**
 * Kanik <> Deepa — Planning & Scheduling Calendar
 * Backend: Google Apps Script (Sheet = database, Drive = attachment store)
 *
 * Deploy: Deploy > New deployment > Web app
 *   Execute as: Me
 *   Who has access: Anyone
 * Copy the /exec URL into app/config.js as API_URL.
 */

/* ============================ CONFIG ============================ */

var CONFIG = {
  // Leave blank on first run — setup() fills these in automatically.
  SHEET_ID: '',
  DRIVE_FOLDER_ID: '',
  APP_NAME: 'Kanik – Deepa Calendar',
  TIMEZONE: 'Asia/Kolkata'
};

// Both users can plan and schedule for themselves AND for each other.
// >>> SET THE TWO PINs BELOW BEFORE DEPLOYING. Use 6 digits each. <<<
// This file is in a public repo, so no real PIN is ever committed here.
var USERS = [
  { username: 'kanik', pin: 'SET-PIN-HERE', name: 'Kanik Singh', role: 'Manager - Admin' },
  { username: 'deepa', pin: 'SET-PIN-HERE', name: 'Deepa',     role: 'Executive Assistant' }
];

var EVENT_HEADERS = [
  'id','title','forWhom','date','startTime','endTime','allDay','category','priority',
  'location','withWhom','notes','attachments','status','reminderMins',
  'createdBy','createdAt','updatedBy','updatedAt','deleted'
];

var LOG_HEADERS = ['timestamp','user','action','eventId','detail'];

/* ============================ SETUP ============================ */

/**
 * Run ONCE from the Apps Script editor (Run > setup).
 * Creates the Sheet + Drive folder and stores their IDs in Script Properties.
 */
function setup() {
  var props = PropertiesService.getScriptProperties();

  var sheetId = props.getProperty('SHEET_ID');
  if (!sheetId) {
    var ss = SpreadsheetApp.create('Kanik-Deepa Calendar — Database');
    ss.setSpreadsheetTimeZone(CONFIG.TIMEZONE);
    sheetId = ss.getId();
    props.setProperty('SHEET_ID', sheetId);
  }

  var folderId = props.getProperty('DRIVE_FOLDER_ID');
  if (!folderId) {
    var folder = DriveApp.createFolder('Kanik-Deepa Calendar — Attachments');
    folderId = folder.getId();
    props.setProperty('DRIVE_FOLDER_ID', folderId);
  }

  ensureSheets_();

  Logger.log('SHEET_ID        = ' + sheetId);
  Logger.log('DRIVE_FOLDER_ID = ' + folderId);
  Logger.log('Sheet URL       = https://docs.google.com/spreadsheets/d/' + sheetId);
  Logger.log('Setup complete. Now deploy as a Web App and copy the /exec URL into app/config.js');
  return { sheetId: sheetId, folderId: folderId };
}

function sheetId_() {
  return CONFIG.SHEET_ID || PropertiesService.getScriptProperties().getProperty('SHEET_ID');
}

function folderId_() {
  return CONFIG.DRIVE_FOLDER_ID || PropertiesService.getScriptProperties().getProperty('DRIVE_FOLDER_ID');
}

function ensureSheets_() {
  var ss = SpreadsheetApp.openById(sheetId_());

  var ev = ss.getSheetByName('Events');
  if (!ev) {
    ev = ss.insertSheet('Events');
    ev.getRange(1, 1, 1, EVENT_HEADERS.length).setValues([EVENT_HEADERS]);
    ev.setFrozenRows(1);
    ev.getRange(1, 1, 1, EVENT_HEADERS.length).setFontWeight('bold').setBackground('#1f2937').setFontColor('#ffffff');
  }

  var lg = ss.getSheetByName('Log');
  if (!lg) {
    lg = ss.insertSheet('Log');
    lg.getRange(1, 1, 1, LOG_HEADERS.length).setValues([LOG_HEADERS]);
    lg.setFrozenRows(1);
    lg.getRange(1, 1, 1, LOG_HEADERS.length).setFontWeight('bold').setBackground('#1f2937').setFontColor('#ffffff');
  }

  var def = ss.getSheetByName('Sheet1');
  if (def && ss.getSheets().length > 1 && def.getLastRow() === 0) ss.deleteSheet(def);

  return ss;
}

function eventsSheet_() { return ensureSheets_().getSheetByName('Events'); }
function logSheet_()    { return ensureSheets_().getSheetByName('Log'); }

/* ============================ ROUTER ============================ */

function doGet(e)  { return handle_(e); }
function doPost(e) { return handle_(e); }

function handle_(e) {
  var out;
  try {
    var params = {};
    if (e && e.postData && e.postData.contents) {
      try { params = JSON.parse(e.postData.contents); } catch (err) { params = {}; }
    }
    if (e && e.parameter) {
      for (var k in e.parameter) if (!(k in params)) params[k] = e.parameter[k];
    }

    var action = params.action || 'ping';

    // Open actions
    if (action === 'ping')  { out = ok_({ app: CONFIG.APP_NAME, time: new Date().toISOString() }); }
    else if (action === 'login') { out = login_(params); }
    else {
      // Everything else needs a valid session token
      var user = requireUser_(params);
      switch (action) {
        case 'list':       out = ok_(listEvents_(params)); break;
        case 'save':       out = ok_(saveEvent_(params, user)); break;
        case 'delete':     out = ok_(deleteEvent_(params, user)); break;
        case 'setStatus':  out = ok_(setStatus_(params, user)); break;
        case 'upload':     out = ok_(uploadFile_(params, user)); break;
        case 'log':        out = ok_(readLog_(params)); break;
        default: out = err_('Unknown action: ' + action);
      }
    }
  } catch (ex) {
    out = err_(ex && ex.message ? ex.message : String(ex));
  }
  return ContentService.createTextOutput(JSON.stringify(out))
    .setMimeType(ContentService.MimeType.JSON);
}

function ok_(data)   { return { ok: true,  data: data }; }
function err_(msg)   { return { ok: false, error: msg }; }

/* ============================ AUTH ============================ */

function tokenFor_(username) {
  var raw = username + '|' + ScriptApp.getScriptId();
  var bytes = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, raw);
  return Utilities.base64EncodeWebSafe(bytes).replace(/=+$/, '');
}

function login_(params) {
  var u = String(params.username || '').trim().toLowerCase();
  var p = String(params.pin || '').trim();
  for (var i = 0; i < USERS.length; i++) {
    if (USERS[i].username === u && USERS[i].pin === p) {
      writeLog_(USERS[i].name, 'login', '', '');
      return ok_({
        token: tokenFor_(u),
        username: USERS[i].username,
        name: USERS[i].name,
        role: USERS[i].role,
        people: USERS.map(function (x) { return { username: x.username, name: x.name, role: x.role }; })
      });
    }
  }
  return err_('Wrong username or PIN');
}

function requireUser_(params) {
  var t = String(params.token || '');
  for (var i = 0; i < USERS.length; i++) {
    if (t && t === tokenFor_(USERS[i].username)) return USERS[i];
  }
  throw new Error('Session expired — please log in again');
}

/* ============================ EVENTS ============================ */

function rowToEvent_(headers, row) {
  var o = {};
  for (var i = 0; i < headers.length; i++) {
    var key = headers[i], val = row[i];
    if (key === 'date' && val instanceof Date) {
      val = Utilities.formatDate(val, CONFIG.TIMEZONE, 'yyyy-MM-dd');
    } else if ((key === 'createdAt' || key === 'updatedAt') && val instanceof Date) {
      val = val.toISOString();
    } else if ((key === 'startTime' || key === 'endTime') && val instanceof Date) {
      val = Utilities.formatDate(val, CONFIG.TIMEZONE, 'HH:mm');
    } else if (key === 'attachments') {
      try { val = val ? JSON.parse(val) : []; } catch (e) { val = []; }
    } else if (key === 'allDay' || key === 'deleted') {
      val = (val === true || val === 'TRUE' || val === 'true' || val === 1);
    } else {
      val = (val === null || val === undefined) ? '' : String(val);
    }
    o[key] = val;
  }
  return o;
}

function listEvents_(params) {
  var sh = eventsSheet_();
  var last = sh.getLastRow();
  if (last < 2) return { events: [], serverTime: new Date().toISOString() };

  var headers = sh.getRange(1, 1, 1, EVENT_HEADERS.length).getValues()[0];
  var values = sh.getRange(2, 1, last - 1, EVENT_HEADERS.length).getValues();

  var from = params.from ? String(params.from) : null; // yyyy-MM-dd
  var to   = params.to   ? String(params.to)   : null;

  var events = [];
  for (var i = 0; i < values.length; i++) {
    var ev = rowToEvent_(headers, values[i]);
    if (!ev.id) continue;
    if (ev.deleted) continue;
    if (from && ev.date < from) continue;
    if (to && ev.date > to) continue;
    events.push(ev);
  }

  events.sort(function (a, b) {
    if (a.date !== b.date) return a.date < b.date ? -1 : 1;
    var at = a.allDay ? '00:00' : (a.startTime || '00:00');
    var bt = b.allDay ? '00:00' : (b.startTime || '00:00');
    return at < bt ? -1 : (at > bt ? 1 : 0);
  });

  return { events: events, serverTime: new Date().toISOString() };
}

function findRowById_(sh, id) {
  var last = sh.getLastRow();
  if (last < 2) return -1;
  var ids = sh.getRange(2, 1, last - 1, 1).getValues();
  for (var i = 0; i < ids.length; i++) {
    if (String(ids[i][0]) === String(id)) return i + 2;
  }
  return -1;
}

function saveEvent_(params, user) {
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    var sh = eventsSheet_();
    var ev = params.event || {};
    var now = new Date();
    var isNew = !ev.id;
    var id = ev.id || ('EV' + now.getTime() + Math.floor(Math.random() * 900 + 100));

    var existing = null, rowNum = -1;
    if (!isNew) {
      rowNum = findRowById_(sh, id);
      if (rowNum > 0) {
        var headers = sh.getRange(1, 1, 1, EVENT_HEADERS.length).getValues()[0];
        existing = rowToEvent_(headers, sh.getRange(rowNum, 1, 1, EVENT_HEADERS.length).getValues()[0]);
      }
    }

    var rec = {
      id: id,
      title: String(ev.title || '').trim() || '(untitled)',
      forWhom: ev.forWhom || 'both',
      date: String(ev.date || Utilities.formatDate(now, CONFIG.TIMEZONE, 'yyyy-MM-dd')),
      startTime: ev.allDay ? '' : String(ev.startTime || ''),
      endTime: ev.allDay ? '' : String(ev.endTime || ''),
      allDay: !!ev.allDay,
      category: ev.category || 'Meeting',
      priority: ev.priority || 'Normal',
      location: String(ev.location || ''),
      withWhom: String(ev.withWhom || ''),
      notes: String(ev.notes || ''),
      attachments: JSON.stringify(ev.attachments || (existing ? existing.attachments : []) || []),
      status: ev.status || (existing ? existing.status : 'Planned') || 'Planned',
      reminderMins: String(ev.reminderMins === undefined ? 30 : ev.reminderMins),
      createdBy: existing ? existing.createdBy : user.name,
      createdAt: existing ? existing.createdAt : now.toISOString(),
      updatedBy: user.name,
      updatedAt: now.toISOString(),
      deleted: false
    };

    var row = EVENT_HEADERS.map(function (h) { return rec[h]; });

    if (rowNum > 0) {
      sh.getRange(rowNum, 1, 1, EVENT_HEADERS.length).setValues([row]);
      writeLog_(user.name, 'updated', id, rec.title + ' on ' + rec.date);
    } else {
      sh.appendRow(row);
      writeLog_(user.name, 'created', id, rec.title + ' on ' + rec.date + ' for ' + rec.forWhom);
    }

    rec.attachments = ev.attachments || (existing ? existing.attachments : []) || [];
    return { event: rec };
  } finally {
    lock.releaseLock();
  }
}

function deleteEvent_(params, user) {
  var sh = eventsSheet_();
  var rowNum = findRowById_(sh, params.id);
  if (rowNum < 0) throw new Error('Event not found');
  var col = EVENT_HEADERS.indexOf('deleted') + 1;
  sh.getRange(rowNum, col).setValue(true);
  sh.getRange(rowNum, EVENT_HEADERS.indexOf('updatedBy') + 1).setValue(user.name);
  sh.getRange(rowNum, EVENT_HEADERS.indexOf('updatedAt') + 1).setValue(new Date().toISOString());
  writeLog_(user.name, 'deleted', params.id, '');
  return { id: params.id };
}

function setStatus_(params, user) {
  var sh = eventsSheet_();
  var rowNum = findRowById_(sh, params.id);
  if (rowNum < 0) throw new Error('Event not found');
  sh.getRange(rowNum, EVENT_HEADERS.indexOf('status') + 1).setValue(params.status);
  sh.getRange(rowNum, EVENT_HEADERS.indexOf('updatedBy') + 1).setValue(user.name);
  sh.getRange(rowNum, EVENT_HEADERS.indexOf('updatedAt') + 1).setValue(new Date().toISOString());
  writeLog_(user.name, 'status → ' + params.status, params.id, '');
  return { id: params.id, status: params.status };
}

/* ======================== ATTACHMENTS ========================= */

/**
 * Accepts ANY file format: voice notes (webm/m4a/mp3), photos, PDF,
 * Excel, Word, zip — whatever the phone or desktop hands over.
 */
function uploadFile_(params, user) {
  var name = String(params.filename || ('file-' + Date.now()));
  var mime = String(params.mimeType || 'application/octet-stream');
  var b64  = String(params.dataBase64 || '');
  if (!b64) throw new Error('No file data received');

  var root = DriveApp.getFolderById(folderId_());
  var monthName = Utilities.formatDate(new Date(), CONFIG.TIMEZONE, 'yyyy-MM');
  var sub;
  var it = root.getFoldersByName(monthName);
  sub = it.hasNext() ? it.next() : root.createFolder(monthName);

  var bytes = Utilities.base64Decode(b64);
  var blob = Utilities.newBlob(bytes, mime, name);
  var file = sub.createFile(blob);
  file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);

  writeLog_(user.name, 'uploaded', String(params.eventId || ''), name);

  return {
    id: file.getId(),
    name: name,
    mimeType: mime,
    size: file.getSize(),
    kind: params.kind || (mime.indexOf('audio') === 0 ? 'voice' : (mime.indexOf('image') === 0 ? 'image' : 'file')),
    url: 'https://drive.google.com/file/d/' + file.getId() + '/view',
    directUrl: 'https://drive.google.com/uc?export=download&id=' + file.getId(),
    uploadedBy: user.name,
    uploadedAt: new Date().toISOString()
  };
}

/* ============================ LOG ============================ */

function writeLog_(userName, action, eventId, detail) {
  try {
    logSheet_().appendRow([new Date(), userName, action, eventId || '', detail || '']);
  } catch (e) { /* logging must never break the request */ }
}

function readLog_(params) {
  var sh = logSheet_();
  var last = sh.getLastRow();
  if (last < 2) return { rows: [] };
  var n = Math.min(100, last - 1);
  var vals = sh.getRange(last - n + 1, 1, n, LOG_HEADERS.length).getValues();
  var rows = vals.map(function (r) {
    return {
      timestamp: r[0] instanceof Date ? r[0].toISOString() : String(r[0]),
      user: String(r[1]), action: String(r[2]), eventId: String(r[3]), detail: String(r[4])
    };
  }).reverse();
  return { rows: rows };
}

/* ====================== DAILY AGENDA MAIL ====================== */

/**
 * Optional: add a time-driven trigger (7:00 AM) on this function to email
 * both of them the day's plan. Set the two addresses below first.
 */
var AGENDA_MAIL_TO = ''; // e.g. 'kanik@example.com,deepa@example.com'

function sendDailyAgenda() {
  if (!AGENDA_MAIL_TO) return;
  var today = Utilities.formatDate(new Date(), CONFIG.TIMEZONE, 'yyyy-MM-dd');
  var res = listEvents_({ from: today, to: today });
  var rows = res.events.map(function (e) {
    var t = e.allDay ? 'All day' : (e.startTime + (e.endTime ? '–' + e.endTime : ''));
    return '<tr><td>' + t + '</td><td>' + e.title + '</td><td>' + e.forWhom +
           '</td><td>' + e.category + '</td><td>' + (e.location || '') + '</td></tr>';
  }).join('');
  var html = '<h3>Plan for ' + today + '</h3>' +
    (rows ? '<table border="1" cellpadding="6" cellspacing="0"><tr><th>Time</th><th>What</th><th>For</th><th>Type</th><th>Where</th></tr>' + rows + '</table>'
          : '<p>Nothing scheduled.</p>');
  MailApp.sendEmail({ to: AGENDA_MAIL_TO, subject: 'Plan for ' + today, htmlBody: html });
}
