/**
 * PAM ADMR relay: receives the finished ADMR Excel file from the ADMR app and adds it
 * to THIS spreadsheet as a new tab right after "Draft" (merges, colours and red text are kept).
 * It runs in Google's cloud under your own Google account, so no laptop or server is needed.
 *
 * SETUP (once):
 *  1. Open your ADMR Google Sheet > Extensions > Apps Script. Delete the sample code and paste this file.
 *  2. Change SECRET below to any password you like (letters and numbers).
 *  3. Left side: Services (+) > "Drive API" > Add. (Version v3.)
 *  4. Deploy > New deployment > type "Web app". Execute as: Me. Who has access: Anyone. Deploy, then Allow access.
 *  5. Copy the Web app URL. Paste it, with the secret, into the ADMR app.
 */
const SECRET = 'CHANGE-THIS-SECRET';

function doGet() { return json_({ ok: true, message: 'PAM ADMR relay is running.' }); }

function doPost(e) {
  const lock = LockService.getScriptLock();
  try {
    lock.waitLock(30000);
    const d = JSON.parse(e.postData.contents);
    if (!d || d.secret !== SECRET) return json_({ ok: false, error: 'Wrong secret. Check the secret in the app matches the script.' });
    const tab = String(d.tab || '').trim();
    if (!tab || tab.length > 31 || /[\[\]:*?\/\\]/.test(tab)) return json_({ ok: false, error: 'Bad tab name.' });
    if (!d.xlsx) return json_({ ok: false, error: 'No report received.' });

    const ss = SpreadsheetApp.getActiveSpreadsheet();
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
