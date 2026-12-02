/**
 * PAM ADMR relay (standalone script in the owner's Google account). Adds the finished ADMR Excel file
 * to the ADMR Google Sheet as a new tab right after "Draft". The master app sets the sheet once a month.
 * Deploy as Web app: Execute as Me, access Anyone. Add the Drive API (v3) service.
 */
const SECRET = 'PAM1994';            // staff apps send this with every report
const ADMIN_CODE = 'PAM1994ADMIN';   // only the master app uses this, to change the sheet
const DEFAULT_SHEET = '1Sd8f4fae80zQHHjksatUVy7ax5Rl961VJDL2H8EJISE'; // ADMR December 2026

function doGet() { return json_({ ok: true, message: 'PAM ADMR relay is running.' }); }

function idFrom_(s) { const m = String(s || '').match(/[-\w]{25,}/); return m ? m[0] : null; }
function currentId_() { return PropertiesService.getScriptProperties().getProperty('SHEET_ID') || DEFAULT_SHEET; }
function target_(d) { return SpreadsheetApp.openById(idFrom_(d && d.sheet) || currentId_()); }

function admin_(d) {
  if (d.admin !== ADMIN_CODE) return json_({ ok: false, error: 'Wrong master code.' });
  if (d.action === 'getSheet') {
    try { return json_({ ok: true, message: 'Reports go to "' + SpreadsheetApp.openById(currentId_()).getName() + '".' }); }
    catch (x) { return json_({ ok: false, error: 'The saved sheet cannot be opened: ' + x.message }); }
  }
  if (d.action === 'setSheet') {
    const id = idFrom_(d.sheet);
    if (!id) return json_({ ok: false, error: 'That is not a Google Sheet link.' });
    let ss;
    try { ss = SpreadsheetApp.openById(id); }
    catch (x) { return json_({ ok: false, error: 'Cannot open that sheet. Make sure it is shared with hunain.hussain13@gmail.com as Editor.' }); }
    PropertiesService.getScriptProperties().setProperty('SHEET_ID', id);
    return json_({ ok: true, message: 'Reports now go to "' + ss.getName() + '".' });
  }
  return json_({ ok: false, error: 'Unknown action.' });
}

// Staff (password only): list the day tabs, or fetch one tab as an Excel file (the app turns it into a PDF).
function read_(d) {
  if (d.secret !== SECRET) return json_({ ok: false, error: 'Wrong password.' });
  const ss = target_(d);
  if (d.action === 'listTabs') {
    return json_({ ok: true, sheet: ss.getName(), tabs: ss.getSheets().map(function (s) { return s.getName(); }) });
  }
  const tab = String(d.tab || '').trim(), src = ss.getSheetByName(tab);
  if (!src) return json_({ ok: false, error: 'Tab ' + tab + ' was not found.' });
  const tmp = SpreadsheetApp.create('ADMR print temp ' + tab);
  try {
    const copy = src.copyTo(tmp); copy.setName(tab);
    tmp.getSheets().forEach(function (s) { if (s.getSheetId() !== copy.getSheetId()) tmp.deleteSheet(s); });
    SpreadsheetApp.flush();
    const res = UrlFetchApp.fetch('https://docs.google.com/spreadsheets/d/' + tmp.getId() + '/export?format=xlsx', { headers: { Authorization: 'Bearer ' + ScriptApp.getOAuthToken() }, muteHttpExceptions: true });
    if (res.getResponseCode() !== 200) return json_({ ok: false, error: 'Could not export the tab (' + res.getResponseCode() + ').' });
    return json_({ ok: true, tab: tab, xlsx: Utilities.base64Encode(res.getContent()) });
  } finally { try { DriveApp.getFileById(tmp.getId()).setTrashed(true); } catch (x) {} }
}

function doPost(e) {
  const lock = LockService.getScriptLock();
  try {
    lock.waitLock(30000);
    const d = JSON.parse(e.postData.contents);
    if (d && (d.action === 'listTabs' || d.action === 'getTab')) return read_(d);
    if (d && d.action) return admin_(d);
    if (!d || d.secret !== SECRET) return json_({ ok: false, error: 'Wrong secret. Check the secret in the app matches the script.' });
    const tab = String(d.tab || '').trim();
    if (!tab || tab.length > 31 || /[\[\]:*?\/\\]/.test(tab)) return json_({ ok: false, error: 'Bad tab name.' });
    if (!d.xlsx) return json_({ ok: false, error: 'No report received.' });

    const ss = target_(d);
    const existing = ss.getSheetByName(tab);
    if (existing && !d.replace) return json_({ ok: false, exists: true, error: 'Tab ' + tab + ' already exists.' });

    const blob = Utilities.newBlob(Utilities.base64Decode(d.xlsx),
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'ADMR temp ' + tab + '.xlsx');
    const tmp = Drive.Files.create({ name: 'ADMR temp ' + tab, mimeType: 'application/vnd.google-apps.spreadsheet' }, blob);
    try {
      const src = SpreadsheetApp.openById(tmp.id).getSheets()[0];
      const copy = src.copyTo(ss);
      if (existing) ss.deleteSheet(existing);
      copy.setName(tab);
      // position: right after "Draft" (or first if there is no Draft tab)
      const draft = ss.getSheetByName('Draft');
      const pos = draft ? draft.getIndex() + 1 : 1;
      ss.setActiveSheet(copy);
      ss.moveActiveSheet(pos);
    } finally {
      try { DriveApp.getFileById(tmp.id).setTrashed(true); } catch (x) {}
    }
    return json_({ ok: true, message: 'Tab ' + tab + ' added to "' + ss.getName() + '" after Draft.' });
  } catch (err) {
    return json_({ ok: false, error: String(err && err.message ? err.message : err) });
  } finally {
    try { lock.releaseLock(); } catch (x) {}
  }
}

function json_(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }
