# Privacy Policy — SheetBookmark

_Last updated: 27 December 2026_

SheetBookmark saves your browser bookmarks into a Google Sheet that lives in **your own
Google Drive**, so you can reach them from any browser.

## The short version

**There is no server.** The extension has no backend, and the developer receives no data of any
kind. Your bookmarks travel directly from your browser to your own Google account, and nowhere else.

## What the extension handles

| Data | Why | Where it goes |
| --- | --- | --- |
| Bookmark page titles, URLs, folder names — and, when you save via the toolbar button, the page's public meta description | This is the thing being synced | A spreadsheet **the extension creates in your own Google Drive** |
| The browser name, OS, and the profile label you type | Written into each row so you can tell which browser saved what | The same spreadsheet |
| The note you write, pre-filled from your text selection or the page's meta description (read only when you open the popup on that page; the page's content is never read) | Saved into that bookmark's row | The same spreadsheet |
| A Google OAuth access token | To authorize writing to that one spreadsheet | Held in your browser's **session memory only**. Never written to disk, never transmitted anywhere except to Google |
| The email address of the Google account that owns your sheet | To renew access to that same account without asking you to choose again | Stored **locally in your browser**, and sent only to Google as part of sign-in. Cleared by Disconnect |
| Your settings, an upload queue, a list of already-saved URLs, and a copy of your sheet's rows (so the popup opens instantly) | To work offline, avoid duplicate rows and show your list quickly | Stored **locally in your browser** (`storage.local`). Never transmitted |
| A short error log (last 50 entries, with web addresses, emails and tokens removed) | So you can copy diagnostics into a bug report if you choose to | Stored **locally in your browser**. Sent nowhere unless you paste it yourself |

## When the extension reads something

| When | What it reads |
| --- | --- |
| You open the popup on a page | That page's title, address, meta description and any text you have selected, to pre-fill the note |
| You right-click and choose "Save link" or "Save this page" | The link's or page's address and title, and any text you selected |
| You press the keyboard shortcut | The title and address of the page you are on |
| You click "Save all open tabs" | The titles and addresses of the tabs in that window. The browser asks your permission the first time, and you can refuse |
| You type `sb` in the address bar | The words you type after it, to search the copy of your list on your device. They are sent nowhere |

Nothing is read in the background, and no page's content is read.

The extension also keeps two small numbers on your device: how many links you have saved by
hand and the date you first used it. They decide when to show a one-time "Rate it" line, and
they never leave your browser.

## What the extension does *not* do

- It does **not** send any data to the developer, or to any third-party server.
- It does **not** collect analytics, telemetry, or tracking of any kind.
- It does **not** read your browsing history. It reads a page's meta description and your selected text only when you open the popup on that page to save it — never the page's content, and never in the background.
- It does **not** sell, rent, or transfer your data to anyone.
- It does **not** modify or delete your existing browser bookmarks. It reads them, and the
  only time it ever creates any is when you click "Get bookmarks from other browsers" —
  new entries are then added inside a dedicated `SheetBookmark` folder, nothing else is
  touched, and nothing is ever deleted.

## Scope of Google Drive access

The extension requests exactly one Google scope: `https://www.googleapis.com/auth/drive.file`.

This is the narrowest Drive scope Google offers. It grants access **only to files the extension
itself creates** — that is, the single spreadsheet named "My SheetBookmark Collection". The extension **cannot see,
read, or touch any other file in your Google Drive**, and that is enforced by Google, not merely
promised here.

## Limited Use

> The use of information received from Google APIs will adhere to the
> [Chrome Web Store User Data Policy](https://developer.chrome.com/docs/webstore/program-policies/limited-use),
> including the Limited Use requirements.

Data is used solely to provide the bookmark-syncing feature that is the extension's single, stated
purpose, and is prominent in its user interface.

## Deleting your data

- **Disconnect** in the extension's options clears the stored token, the account email, the sheet
  reference, the list of already-saved URLs and the local copy of your rows on that browser.
  Bookmarks still waiting to upload are kept, so they are not lost, and upload when you reconnect.
- **Reset this install** clears everything the extension stored on that browser, including
  waiting bookmarks and the error log.
- The spreadsheet is yours. Delete it from Google Drive at any time, like any other file.
- Revoke the extension's access entirely at
  [myaccount.google.com/permissions](https://myaccount.google.com/permissions).

## Contact

Questions: `iitbhu.rishish7@gmail.com`
