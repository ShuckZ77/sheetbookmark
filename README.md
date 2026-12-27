# SheetBookmark — a free bookmark manager in a Google Sheet you own

**Never lose a good link.** SheetBookmark is a free, open-source browser extension that saves your bookmarks as rows in a Google Sheet in your own Google Drive. It works in Chrome, Firefox, Edge, Brave and Vivaldi, and there is no server behind it.

<p align="center">
  <a href="https://chromewebstore.google.com/detail/fcbldfnjpjfapdpoejhfecaghgjaninh"><img alt="Add to Chrome" src="https://img.shields.io/badge/Chrome-Add%20to%20Chrome-4285F4?style=for-the-badge&logo=googlechrome&logoColor=white"></a>
  <a href="https://addons.mozilla.org/en-US/firefox/addon/sheetbookmark/"><img alt="Add to Firefox" src="https://img.shields.io/badge/Firefox-Add%20to%20Firefox-FF7139?style=for-the-badge&logo=firefoxbrowser&logoColor=white"></a>
  <a href="https://microsoftedge.microsoft.com/addons/detail/sheetbookmark/fjadhifmdkopfimmeedolddpaihkfhdc"><img alt="Get for Edge" src="https://img.shields.io/badge/Edge-Get%20for%20Edge-0C88DA?style=for-the-badge&logo=microsoftedge&logoColor=white"></a>
</p>

<p align="center">
  <a href="https://shuckz77.github.io/sheetbookmark/"><b>Website and live demo</b></a> ·
  <a href="https://shuckz77.github.io/sheetbookmark/changelog.html">What’s new</a> ·
  <a href="https://shuckz77.github.io/sheetbookmark/compare.html">Compare</a> ·
  <a href="https://shuckz77.github.io/sheetbookmark/PRIVACY.html">Privacy</a>
</p>

<p align="center">
  <a href="https://chromewebstore.google.com/detail/fcbldfnjpjfapdpoejhfecaghgjaninh"><img alt="Chrome Web Store version" src="https://img.shields.io/chrome-web-store/v/fcbldfnjpjfapdpoejhfecaghgjaninh?label=Chrome%20Web%20Store&color=047857"></a>
  <a href="https://addons.mozilla.org/en-US/firefox/addon/sheetbookmark/"><img alt="Firefox Add-ons version" src="https://img.shields.io/amo/v/sheetbookmark?label=Firefox%20Add-ons&color=047857"></a>
  <a href="LICENSE"><img alt="License: AGPL v3" src="https://img.shields.io/badge/License-AGPL_v3-1d4ed8.svg"></a>
  <img alt="No dependencies" src="https://img.shields.io/badge/dependencies-0-047857">
  <img alt="Manifest V3" src="https://img.shields.io/badge/Manifest-V3-1d4ed8">
</p>

<p align="center">
  <img src="assets/save.png" width="860" alt="The SheetBookmark popup open over a web page: a Save this tab button, a note filled from the highlighted sentence, a tag, and the list of saved links" />
</p>

## What it does

| | |
|---|---|
| **Save in one click** | The toolbar button, `Ctrl/Cmd+D`, `Alt+Shift+S`, or a right-click on any link. Or save every open tab at once. |
| **Find it from the address bar** | Type `sb`, a space and a few words. It searches the links from every browser, even offline. |
| **Notes and tags** | The note fills itself from the text you highlighted. Tags are plain `#words`, with suggestions from your own earlier tags. No AI. |
| **One sheet, a tab per browser** | Chrome, Firefox and Edge each write to their own tab in the same spreadsheet. Move columns, add your own, rename anything. |
| **Export what you already have** | On first connection it copies your existing browser bookmarks into the sheet, with folders and dates. Google Sheets then downloads them as Excel or CSV. |
| **Private by design** | No server, no analytics, no account with us. Google’s `drive.file` permission limits the extension to the one sheet it created. |

<table>
  <tr>
    <td width="50%"><img src="assets/sheet.png" alt="Chrome, Firefox and Edge each feed their own tab in one Google Sheet of saved links" /></td>
    <td width="50%"><img src="assets/address-bar.png" alt="Typing sb and a word in the address bar shows matching saved links" /></td>
  </tr>
  <tr>
    <td width="50%"><img src="assets/tabs.png" alt="Before and after: 23 open tabs become rows in the sheet, tagged with the date" /></td>
    <td width="50%"><img src="assets/tags.png" alt="The popup with a note and a tag, and the same list filtered by the #travel tag" /></td>
  </tr>
</table>

> Version 2.0 adds address-bar search, tags, right-click save, save all open tabs and a fix for repeated sign-in. It reaches each store as soon as that store approves it. [Release notes](https://shuckz77.github.io/sheetbookmark/changelog.html).

## Get started

1. Install it from the [Chrome Web Store](https://chromewebstore.google.com/detail/fcbldfnjpjfapdpoejhfecaghgjaninh), [Firefox Add-ons](https://addons.mozilla.org/en-US/firefox/addon/sheetbookmark/) or [Edge Add-ons](https://microsoftedge.microsoft.com/addons/detail/sheetbookmark/fjadhifmdkopfimmeedolddpaihkfhdc). Brave and Vivaldi use the Chrome listing.
2. Click the toolbar button, then **Connect Google Sheets**, and choose your Google account.
3. Save a page. It is now a row in a spreadsheet called **My SheetBookmark Collection** in your Drive.

To use the same sheet from another browser or computer, install the extension there and connect the same Google account.

## Other browsers

SheetBookmark is published in three stores, which cover most desktop browsers.

| Browser | Install from | Status |
|---|---|---|
| Chrome | [Chrome Web Store](https://chromewebstore.google.com/detail/fcbldfnjpjfapdpoejhfecaghgjaninh) | Supported |
| Microsoft Edge | [Edge Add-ons](https://microsoftedge.microsoft.com/addons/detail/sheetbookmark/fjadhifmdkopfimmeedolddpaihkfhdc) | Supported |
| Firefox | [Firefox Add-ons](https://addons.mozilla.org/en-US/firefox/addon/sheetbookmark/) | Supported |
| Brave | Chrome Web Store | Tested |
| Vivaldi | Chrome Web Store | Tested |
| LibreWolf | Firefox Add-ons | Tested. Allow cookies for `accounts.google.com`, or it asks you to connect after every restart |
| Opera, Arc, Chromium and other Chromium-based browsers | Chrome Web Store | Not tested yet. Needs Chromium 113 or newer |
| Waterfox, Zen, Floorp and other Firefox-based browsers | Firefox Add-ons | Not tested yet. Needs a Firefox 140 base or newer |
| Safari, and any browser on a phone | — | Not supported |

Step-by-step for each: [Install in Brave, Vivaldi, LibreWolf and other browsers](https://shuckz77.github.io/sheetbookmark/install-in-brave-vivaldi-librewolf.html). If you try one marked "not tested yet", please [tell us how it went](https://github.com/ShuckZ77/sheetbookmark/issues/new/choose).

## Guides

- [Export Chrome bookmarks to Google Sheets, Excel or CSV](https://shuckz77.github.io/sheetbookmark/export-chrome-bookmarks-to-google-sheets.html)
- [Save bookmarks to a Google Sheet](https://shuckz77.github.io/sheetbookmark/save-bookmarks-to-google-sheets.html)
- [Save all open tabs to a spreadsheet](https://shuckz77.github.io/sheetbookmark/save-open-tabs-to-google-sheets.html)
- [Install in Brave, Vivaldi, LibreWolf and other browsers](https://shuckz77.github.io/sheetbookmark/install-in-brave-vivaldi-librewolf.html)
- [A Pocket alternative you own](https://shuckz77.github.io/sheetbookmark/pocket-alternative.html)
- [SheetBookmark compared with Raindrop.io, floccus, Pocket and browser sync](https://shuckz77.github.io/sheetbookmark/compare.html)

## Why a spreadsheet?

Because it is yours. Your bookmarks are an ordinary file in your own Drive, which you can sort, filter, share, script and download. They are not rows in somebody else’s database. If this extension disappeared tomorrow, the file would still be there.

## How it works

```
 your browser ──(Google Sheets API, your own sign-in)──▶ one spreadsheet in your Drive
      ▲                                                        │
      └──────────── other browsers read the same file ◀────────┘
```

- **No backend.** The extension talks to Google directly with a short-lived token from your own sign-in. There is nothing for us to run, and nothing for us to see.
- **Narrow access.** The `drive.file` permission lets the extension open only the file it created.
- **Offline-friendly.** Saves made while offline wait on the device and upload later. Search uses a copy kept on the device.
- **Small.** Plain JavaScript, Manifest V3, no dependencies, no content scripts, no background polling.

## What it does not do

- It is not a mirror of your bookmark folders. Edits and deletions in one browser are not carried to the others. [floccus](https://floccus.org) does that well.
- There is no phone app. The sheet opens in the Google Sheets app.
- It saves links, not page content. There is no reader view or archive.
- It needs a Google account.

## FAQ

**Can it read my passwords or history?** No. Browsers give extensions no access to passwords, and SheetBookmark asks for no history permission. When you open the popup, it reads that page’s description and your highlighted text to pre-fill the note, and nothing else.

**What if I rename the sheet or delete a row?** Rename and move anything. The extension follows the file, not its name. Deleting a row makes that page saveable again.

**Why does it ask me to sign in again?** It should not, as long as the browser stays signed in to Google. Browsers that delete cookies on exit, such as LibreWolf, need `accounts.google.com` allowed to keep its cookies.

**What does it cost?** Nothing. There is no paid plan.

More answers are on the [website](https://shuckz77.github.io/sheetbookmark/#faq).

## Build it yourself

```bash
git clone https://github.com/ShuckZ77/sheetbookmark.git
cd sheetbookmark
npm test          # 141 tests, no browser needed
npm run build     # writes dist/chrome and dist/firefox
```

Then load `dist/chrome` at `chrome://extensions` (Developer mode → Load unpacked) or `dist/firefox/manifest.json` at `about:debugging`. Node 20 or newer is all you need. See the [development guide](guides/DEVELOPMENT.md).

## Contributing and support

- [Report a problem](https://github.com/ShuckZ77/sheetbookmark/issues/new/choose) or suggest an idea
- [How to contribute](CONTRIBUTING.md)
- [Security policy](SECURITY.md)

If SheetBookmark is useful to you, a star on this repository or a short review in your browser’s store helps other people find it.

## Licence

[AGPL-3.0](LICENSE) © ShuckZ77. Use it, learn from it and build on it. If you distribute a changed version, share your changes under the same licence.
