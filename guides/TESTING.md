# Testing locally on Chrome, Edge and Firefox

Do this before publishing anywhere. One machine is enough.

## 0. Prerequisites (once)

1. You have your own Google OAuth client. In the [Google Cloud console](https://console.cloud.google.com),
   create a project, enable the **Google Sheets API** and the **Google Drive API**, add the single
   scope `https://www.googleapis.com/auth/drive.file`, and create a client of type **Web application**
   (not "Chrome Extension", which Firefox cannot use). Register these redirect URIs on it:
   - `https://lmkchpbfpmencebnadolcfpchmfcnapg.chromiumapp.org/` — covers Chrome **and** Edge
     unpacked builds, because the dev build pins the extension ID via the manifest `key`.
   - The Firefox loopback URI (`http://127.0.0.1/mozoauth2/<hash>`) — load `dist/firefox` via
     `about:debugging`, click **Inspect**, run `browser.identity.getRedirectURL()` in the console,
     and take the first label of the returned hostname as `<hash>`.
2. Client ID baked: `echo "YOUR-ID.apps.googleusercontent.com" > .keys/client-id.txt`
3. Build: `npm run build`
4. If your OAuth app is still in **Testing** status, add your Google account as a test user.

## 1. Load the extension

| Browser | Where | What to pick |
| --- | --- | --- |
| Chrome | `chrome://extensions` → Developer mode → **Load unpacked** | `dist/chrome` folder |
| Edge | `edge://extensions` → Developer mode → **Load unpacked** | `dist/chrome` folder (same build — Edge is Chromium) |
| Firefox | `about:debugging#/runtime/this-firefox` → **Load Temporary Add-on** | `dist/firefox/manifest.json` |

Firefox temporary add-ons vanish on restart — reload them each session.

## 2. Verification checklist

Run in this order; each step exercises a different subsystem.

1. **Connect (Chrome first).** Options → Connect Google Sheets → approve. ✅ A *SheetBookmark*
   spreadsheet appears in Drive with one tab named after your profile label, and your existing
   bookmarks are imported into it.
2. **Instant capture.** `Cmd/Ctrl+D` any page. ✅ Row appears in Chrome's tab within seconds.
3. **Dedupe.** Toolbar-save the same page. ✅ "Already saved", no second row.
4. **Second browser joins (Edge).** Connect in Edge. ✅ No new spreadsheet; a second tab appears in
   the same sheet.
5. **Cross-browser read.** Open the popup in Edge. ✅ Chrome's bookmarks are listed and filterable.
6. **Sheet→browser.** Edge options → *Get bookmarks from other browsers*. ✅ A `SheetBookmark`
   bookmarks folder appears containing Chrome's bookmarks; nothing else changes.
7. **Rename-proofing.** Rename the spreadsheet and a tab in the Sheets UI, then save a bookmark.
   ✅ Row lands in the renamed tab; no duplicate sheet or tab is created.
8. **Manual mode.** Options → cadence → *Manual only*; `Cmd/Ctrl+D` a page. ✅ Toolbar icon shows a
   count badge; nothing syncs until *Sync now*.
9. **Firefox.** Repeat 1, 2 and 5 in Firefox (its OAuth window uses the loopback redirect).
10. **Disconnect/reset.** ✅ Signs out locally; the sheet in Drive is untouched.

## 3. Where to look when something fails

- **Chrome/Edge:** `chrome://extensions` → the extension → *Service worker* → Inspect → Console.
- **Firefox:** `about:debugging` → the extension → **Inspect**.
- OAuth error `redirect_uri_mismatch` → read the `redirect_uri=` shown in the error. If it is NOT
  `https://lmkchpbfpmencebnadolcfpchmfcnapg.chromiumapp.org/`, the loaded `dist/chrome` has lost
  its manifest `key` (Chrome then derives a machine-specific id from the folder path) — run
  `npm run build`, then **reload the extension**, and confirm the id on `chrome://extensions` reads
  `lmkchpbfpmencebnadolcfpchmfcnapg`. If the URI *is* the pinned one, it simply isn't registered on
  the OAuth client yet.
- `403` on API calls → Sheets/Drive API not enabled on the Cloud project, or you're not a test user.
