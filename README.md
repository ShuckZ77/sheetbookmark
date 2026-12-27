# SheetBookmark — a free bookmark manager in a Google Sheet you own

<p align="center">
  <a href="https://chromewebstore.google.com/detail/fcbldfnjpjfapdpoejhfecaghgjaninh"><img alt="Chrome Web Store" src="https://img.shields.io/badge/Chrome-Add%20to%20Chrome-4285F4?style=for-the-badge&logo=googlechrome&logoColor=white"></a>
  <a href="https://microsoftedge.microsoft.com/addons/detail/sheetbookmark/fjadhifmdkopfimmeedolddpaihkfhdc"><img alt="Edge Add-ons" src="https://img.shields.io/badge/Edge-Get%20for%20Edge-0C88DA?style=for-the-badge&logo=microsoftedge&logoColor=white"></a>
  <a href="https://addons.mozilla.org/en-US/firefox/addon/sheetbookmark/"><img alt="Firefox Add-ons" src="https://img.shields.io/badge/Firefox-Add%20to%20Firefox-FF7139?style=for-the-badge&logo=firefoxbrowser&logoColor=white"></a>
</p>


**Never lose a good link.** SheetBookmark is a free, open-source bookmark manager that saves your links as rows in a Google Sheet in your own Google Drive, from Chrome, Firefox and Edge, with no server.

<p align="center">
  <img src="assets/demo.gif" width="720" alt="SheetBookmark popup: saving a bookmark with a note, which instantly appears on top of the cross-browser list" />
</p>

[![Chrome Web Store](https://img.shields.io/chrome-web-store/v/fcbldfnjpjfapdpoejhfecaghgjaninh?label=Chrome%20Web%20Store&color=047857)](https://chromewebstore.google.com/detail/fcbldfnjpjfapdpoejhfecaghgjaninh) [![Users](https://img.shields.io/chrome-web-store/users/fcbldfnjpjfapdpoejhfecaghgjaninh?color=1d4ed8)](https://chromewebstore.google.com/detail/fcbldfnjpjfapdpoejhfecaghgjaninh) [![Firefox Add-on](https://img.shields.io/amo/v/sheetbookmark?label=Firefox%20Add-ons&color=047857)](https://addons.mozilla.org/en-US/firefox/addon/sheetbookmark/) [![Firefox Users](https://img.shields.io/amo/users/sheetbookmark?color=1d4ed8)](https://addons.mozilla.org/en-US/firefox/addon/sheetbookmark/) [![License: AGPL v3](https://img.shields.io/badge/License-AGPL_v3-1d4ed8.svg)](LICENSE) · [Website](https://shuckz77.github.io/sheetbookmark/) · [Privacy](https://shuckz77.github.io/sheetbookmark/PRIVACY.html)

## What it does

- ⚡ **Saved in seconds** — one click, `Ctrl/Cmd+D`, a right-click on any link, or `Alt+Shift+S`; or save every open tab at once
- 🔎 **Find it from the address bar** — type `sb`, a space and a few words; it searches every browser's links, even offline
- ✍️ **Notes and tags** — the note fills itself from your highlighted text; tags are plain `#words` you can filter by
- 📑 **One Google Sheet, a tab per browser** — Chrome, Firefox, Edge, Brave, Vivaldi each write to their own tab; rename, move columns, add your own
- 🔁 **Bring links in** — copy what your other browsers saved into this one (it only adds, never deletes)
- 🪶 **Light** — no content scripts, no background polling; it does nothing until you save a link

**New in 2.0:** address-bar search, tags, right-click save, save all open tabs, and a fix for repeated sign-in. [See what's new](https://shuckz77.github.io/sheetbookmark/changelog.html).

## Why a spreadsheet?

Because you own it. Sort, filter, add columns, export, grep — your bookmarks are a normal file in **your** Drive, not rows in someone's database. The extension uses Google's narrow `drive.file` scope: it *cannot* see anything in your Drive except the one sheet it creates.

## Get it

**[▸ Chrome Web Store](https://chromewebstore.google.com/detail/fcbldfnjpjfapdpoejhfecaghgjaninh)**  ·  **[▸ Edge Add-ons](https://microsoftedge.microsoft.com/addons/detail/sheetbookmark/fjadhifmdkopfimmeedolddpaihkfhdc)**  ·  **[▸ Firefox Add-ons](https://addons.mozilla.org/en-US/firefox/addon/sheetbookmark/)**

Free and open source. Also works on Brave & Vivaldi (install from the Chrome listing).

## How do I see the same bookmarks in Chrome and Firefox?

1. Install SheetBookmark in both browsers
2. Click **Connect Google Sheets** in each (same Google account)
3. Done — each browser finds the shared sheet and adds its own tab; bookmark as you always did

## FAQ

**Does it work across computers?** Yes — the sheet lives in your Drive; any install on the same Google account joins it.

**Can it read my passwords or history?** No. Browsers expose no password API to extensions, and SheetBookmark requests no history permission. When you open the popup to save a page, it reads only that page's meta description and your selected text to pre-fill a note — never the page's content, never in the background.

**What if I rename the sheet, or delete a row?** Rename/move anything — saving follows the file, not the name. Deleting a row makes that page saveable again.

**What does it cost?** Nothing, for everyone, forever. Licensed **AGPL-3.0**: build on it freely — and share your improvements openly, with attribution. Improvements belong [here](CONTRIBUTING.md), not in closed copies.

## Honest limitations

- Deletions don't propagate to browsers — the sheet is an append-friendly log (deleting a *row* is how you "unsave")
- Only bookmark *creation* is captured, not later edits to native bookmarks
- Sign-in renews silently but needs one click if you're logged out of Google in that browser

---

Made for people who live in more than one browser. [Contribute](CONTRIBUTING.md) · [Report a problem](https://github.com/ShuckZ77/sheetbookmark/issues/new) · [Development guide](guides/DEVELOPMENT.md) · AGPL-3.0 © ShuckZ77
