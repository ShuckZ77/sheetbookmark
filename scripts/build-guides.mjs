/**
 * Writes the how-to guide pages in docs/ from the data below, so all of them share one
 * look, one navigation bar and structured data built from the text that is visible.
 *
 *   node scripts/build-guides.mjs     → run after editing a guide here
 */
import { writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const SITE = 'https://shuckz77.github.io/sheetbookmark/';
const UPDATED = '2026-12-27';
const docs = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../docs');

const STORES = {
  chrome: 'https://chromewebstore.google.com/detail/fcbldfnjpjfapdpoejhfecaghgjaninh',
  firefox: 'https://addons.mozilla.org/en-US/firefox/addon/sheetbookmark/',
  edge: 'https://microsoftedge.microsoft.com/addons/detail/sheetbookmark/fjadhifmdkopfimmeedolddpaihkfhdc',
};

export const GUIDES = [
  {
    slug: 'export-chrome-bookmarks-to-google-sheets',
    image: ['sheet', 'Chrome, Firefox and Edge each write to their own tab in one Google Sheet of saved bookmarks'],
    nav: 'Export browser bookmarks to a spreadsheet',
    title: 'How to export Chrome bookmarks to Google Sheets, Excel or CSV',
    description:
      'Chrome only exports bookmarks as an HTML file. Here is how to get them into Google Sheets, Excel or CSV in about a minute, with folders and dates. Works in Firefox and Edge too.',
    lead:
      'Chrome, Firefox and Edge can only export bookmarks as an HTML file, which a spreadsheet cannot open as rows. This guide gets every bookmark into a Google Sheet, one row each, with its folder and the date you saved it. From there, Excel and CSV are one download away.',
    answer:
      'Install the free SheetBookmark extension and click Connect Google Sheets. It copies the bookmarks already in your browser into a Google Sheet in your own Drive. Then use File → Download in Google Sheets to get an Excel or CSV file.',
    howTo: 'Export browser bookmarks to Google Sheets',
    steps: [
      ['Install SheetBookmark', `Add it from the <a href="${STORES.chrome}">Chrome Web Store</a>, <a href="${STORES.firefox}">Firefox Add-ons</a> or <a href="${STORES.edge}">Edge Add-ons</a>. It is free and open source. Brave and Vivaldi use the Chrome listing.`],
      ['Connect your Google account', 'Click the SheetBookmark button in the toolbar, then <b>Connect Google Sheets</b>, and choose your Google account. The extension asks for one narrow permission: it can open only the spreadsheet it creates, and nothing else in your Drive.'],
      ['Wait for the copy to finish', 'SheetBookmark creates a spreadsheet called <b>My SheetBookmark Collection</b> and copies in the bookmarks already in this browser. Each one becomes a row with its title, address, folder and original date. A few thousand bookmarks take well under a minute.'],
      ['Open the sheet', 'Click <b>Open sheet</b> in the popup. You will see one tab for this browser. Sort by date, filter by folder, or search with Ctrl+F like any spreadsheet.'],
      ['Download as Excel or CSV', 'In Google Sheets choose <b>File → Download</b>, then <b>Microsoft Excel (.xlsx)</b> or <b>Comma-separated values (.csv)</b>. CSV downloads the tab you are looking at.'],
    ],
    sections: [
      ['What you get in the sheet', `<p>Every bookmark is one row. These are the columns:</p>
<div class="table-wrap"><table>
<tr><th>Column</th><th>What it holds</th></tr>
<tr><td><code>timestamp</code></td><td>When the bookmark was created, in your local time</td></tr>
<tr><td><code>folder</code></td><td>The bookmark folder it sits in, for example <i>Bookmarks bar / Recipes</i></td></tr>
<tr><td><code>title</code></td><td>The page title</td></tr>
<tr><td><code>url</code></td><td>The page address</td></tr>
<tr><td><code>note</code></td><td>Your note and any <code>#tags</code> (empty for exported bookmarks)</td></tr>
<tr><td><code>browser</code>, <code>os</code>, <code>source</code></td><td>Which browser and computer the row came from, and how it was saved</td></tr>
</table></div>
<p>You can move columns around and add your own. The extension reads the header row, so it keeps working.</p>`],
      ['The manual way, without an extension', `<p>If you would rather not install anything, you can still do it by hand. It takes longer and loses the folder names unless you clean the file up.</p>
<ol>
<li>In Chrome open <b>Bookmarks → Bookmark manager</b>, click the three dots at the top right, and choose <b>Export bookmarks</b>. Firefox: <b>Bookmarks → Manage bookmarks → Import and Backup → Export Bookmarks to HTML</b>. Edge: <b>Favorites → ⋯ → Export favorites</b>.</li>
<li>You now have an HTML file. Open it in your browser, select all, copy, and paste into an empty Google Sheet. The titles arrive as links in one column.</li>
<li>To split the address into its own column you need a formula or a script, and dates and folders are not carried over.</li>
</ol>
<p>That is the gap this extension fills: the same result with folders and dates, and no clean-up.</p>`],
      ['Exporting again later', '<p>New bookmarks are added to the sheet as you create them, so the sheet stays current on its own. If you added bookmarks while the extension was switched off, open its settings and click <b>Export my browser bookmarks</b>. It adds only what is missing and never creates duplicates.</p>'],
    ],
    faq: [
      ['Can I export Firefox or Edge bookmarks the same way?', 'Yes. Install SheetBookmark in that browser and connect the same Google account. Each browser gets its own tab in the same spreadsheet, so you end up with all your bookmarks in one file.'],
      ['Does it work for thousands of bookmarks?', 'Yes. Bookmarks are sent in batches of 2,000, and a Google Sheet holds far more rows than a bookmark collection needs.'],
      ['Will this change or delete my browser bookmarks?', 'No. Exporting only reads your bookmarks and writes rows to the sheet. Nothing in the browser is changed.'],
      ['Can I get a CSV without a Google account?', 'Not with SheetBookmark, because the sheet lives in Google Drive. Without a Google account, use the manual HTML export described above.'],
      ['Who can see my bookmarks?', 'Only you. There is no SheetBookmark server. Your browser talks directly to Google, and the spreadsheet is a private file in your own Drive.'],
    ],
  },
  {
    slug: 'save-bookmarks-to-google-sheets',
    image: ['save', 'The SheetBookmark popup open over a web page, with a Save this tab button, a note and a tag'],
    nav: 'Save bookmarks to a Google Sheet',
    title: 'How to save bookmarks to a Google Sheet',
    description:
      'Save any web page as a row in a Google Sheet with one click: title, link, note, tags and date. Free, open source, and the sheet stays in your own Google Drive.',
    lead:
      'A spreadsheet is a good home for links. You can sort it, filter it, share it and keep it for years. This guide sets up one-click saving from your browser into a Google Sheet that you own.',
    answer:
      'Install the free SheetBookmark extension, click Connect Google Sheets once, and from then on every page you save with the toolbar button, Ctrl+D or Alt+Shift+S becomes a row in a Google Sheet in your own Drive.',
    howTo: 'Save bookmarks to a Google Sheet',
    steps: [
      ['Install SheetBookmark', `Add it from the <a href="${STORES.chrome}">Chrome Web Store</a>, <a href="${STORES.firefox}">Firefox Add-ons</a> or <a href="${STORES.edge}">Edge Add-ons</a>. Brave and Vivaldi use the Chrome listing.`],
      ['Connect Google Sheets', 'Click the toolbar button, then <b>Connect Google Sheets</b>, and pick your Google account. The extension creates one spreadsheet called <b>My SheetBookmark Collection</b> and can open only that file.'],
      ['Save a page', 'On any page, click the toolbar button and press <b>Save</b>. The row is written straight away: title, address, date, browser.'],
      ['Add a note and tags', 'Type a note, or highlight text on the page before you open the popup and the note fills itself. Add tags such as <code>recipes</code> or <code>work</code>. The extension suggests tags you have used before on the same site.'],
      ['Find it again', 'Click in the address bar, type <b>sb</b>, a space, and a few words. Results come from the links saved in every browser, and the search works offline.'],
    ],
    sections: [
      ['Four ways to save', `<div class="table-wrap"><table>
<tr><th>How</th><th>Good for</th></tr>
<tr><td>Toolbar button</td><td>Saving with a note and tags</td></tr>
<tr><td><b>Ctrl+D</b> / <b>Cmd+D</b></td><td>Your normal bookmark habit. The browser bookmark is copied to the sheet</td></tr>
<tr><td><b>Alt+Shift+S</b></td><td>Saving silently, without opening anything</td></tr>
<tr><td>Right-click a link or page</td><td>Saving a link without opening it, or saving selected text as the note</td></tr>
</table></div>
<p>There is also <b>Save all open tabs</b>, which writes every tab in the window as rows tagged with today’s date. <a href="save-open-tabs-to-google-sheets.html">More about saving tabs</a>.</p>`],
      ['Why not just paste links into a sheet?', '<p>You can, and for ten links it is fine. It stops working when saving has to be fast. Copying the address, switching tabs, pasting, typing the title and the date takes about twenty seconds each time, so most links never get saved. One click takes one second, and the row is always complete.</p>'],
      ['Use the same sheet from every browser', '<p>Install the extension in Chrome, Firefox and Edge and connect the same Google account in each. Every browser writes to its own tab in the same spreadsheet. The popup and the address-bar search look across all of them.</p>'],
      ['What it does not do', '<p>It saves links, not pages. There is no reader view and no offline copy of the article. It also does not mirror your bookmark folders between browsers: if you delete a bookmark in Chrome, the row stays in the sheet. For an exact folder mirror, <a href="compare.html">floccus is the better tool</a>.</p>'],
    ],
    faq: [
      ['Is it free?', 'Yes. There is no paid plan, no account to create besides your Google account, and the code is open source under AGPL-3.0.'],
      ['Can the extension see my other Google Drive files?', 'No. It uses Google’s drive.file permission, which only allows access to the one spreadsheet the extension created.'],
      ['Can I edit the sheet by hand?', 'Yes. Add columns, move columns, rename the file, sort and filter. Deleting a row makes that page count as not saved, so you can save it again.'],
      ['Does it work offline?', 'Saving while offline puts the link in a waiting list, and it is written to the sheet when you are back online. Searching your saved links works offline.'],
      ['Can I save from my phone?', 'Not yet. There is no phone app. You can open and edit the sheet in the Google Sheets app on any phone.'],
    ],
  },
  {
    slug: 'save-open-tabs-to-google-sheets',
    image: ['tabs', 'Before and after: 23 open tabs become rows in a Google Sheet, tagged with the date'],
    nav: 'Save all open tabs to a spreadsheet',
    title: 'How to save all open tabs to a Google Sheet',
    description:
      'Too many tabs open? Save every tab in the window to a Google Sheet in one click, tagged with today’s date, then close them. Free and open source.',
    lead:
      'Tabs pile up because closing them feels like losing them. Save the whole window as rows in a spreadsheet, close everything, and come back to the list when you need it.',
    answer:
      'With the free SheetBookmark extension, open the popup and click Save all open tabs. Every tab in the window becomes a row in your Google Sheet, tagged with today’s date, so you can close them safely.',
    howTo: 'Save all open tabs to a Google Sheet',
    steps: [
      ['Install and connect', `Add SheetBookmark from the <a href="${STORES.chrome}">Chrome Web Store</a>, <a href="${STORES.firefox}">Firefox Add-ons</a> or <a href="${STORES.edge}">Edge Add-ons</a>, then click <b>Connect Google Sheets</b> once.`],
      ['Click “Save all open tabs”', 'Open the popup and click <b>Save all open tabs</b> at the bottom.'],
      ['Allow reading open tabs', 'The first time, the browser asks whether SheetBookmark may read your open tabs. The extension asks for this only now, when you use the feature, and never reads tabs in the background.'],
      ['Close the window', 'Each tab is now a row with its title and address, tagged <code>#tabs-2026-12-27</code> with the date of the day. Tabs that were already saved are skipped.'],
      ['Get them back', 'Type <b>sb tabs-2026-12-27</b> in the address bar, or filter the sheet by that tag, and open what you need.'],
    ],
    sections: [
      ['How this differs from a tab manager', '<p>Tab managers such as OneTab keep the list inside the browser, on that one computer. If the browser profile is lost, the list is gone. Here the list is a normal spreadsheet in your Google Drive. You can open it on another computer, share it with someone, or keep it for years.</p><p>The trade-off: it does not restore a whole window with one click, and it does not remember tab groups. It is a list of links, not a session snapshot.</p>'],
      ['Good uses', '<ul><li><b>Research sessions.</b> Save twenty tabs about one topic, then rename the tag in the sheet to something meaningful.</li><li><b>End of the working day.</b> Save, close, start clean tomorrow.</li><li><b>Handing over.</b> Share the sheet, or copy the rows into an email.</li></ul>'],
    ],
    faq: [
      ['Does it save tabs from all windows?', 'No, only the window you are in. Run it once in each window you want to keep.'],
      ['Does it save private or incognito tabs?', 'Only if you have allowed the extension to run in private windows, which is off by default in every browser.'],
      ['Will it save the same page twice?', 'No. Pages already in your sheet are skipped.'],
      ['Can I remove the permission later?', 'Yes. The permission to read open tabs is optional. You can remove it in the browser’s extension settings and everything else keeps working.'],
    ],
  },
  {
    slug: 'pocket-alternative',
    image: ['save', 'The SheetBookmark popup open over a web page, with a Save this tab button, a note and a tag'],
    nav: 'A Pocket alternative you own',
    article: true,
    title: 'A free Pocket alternative that keeps links in your own Drive',
    description:
      'Pocket shut down in July 2025. SheetBookmark is a free, open-source way to save links with notes and tags into a Google Sheet you own, so the list cannot be shut down.',
    lead:
      'Pocket closed in July 2025 and its export closed that October. The lesson many people took from it: a list of saved links should live somewhere you control. This page explains what SheetBookmark replaces, what it does not, and how to bring an old Pocket export along.',
    answer:
      'SheetBookmark is a free, open-source browser extension that saves links with notes and tags as rows in a Google Sheet in your own Google Drive. There is no service behind it that could close. It does not have Pocket’s reader view or phone app.',
    sections: [
      ['What you keep, and what you lose', `<div class="table-wrap"><table>
<tr><th>Pocket had</th><th>SheetBookmark</th></tr>
<tr><td>One-click save from the browser</td><td>Yes: toolbar button, Ctrl+D, Alt+Shift+S, right-click</td></tr>
<tr><td>Tags</td><td>Yes, with suggestions from your own earlier tags</td></tr>
<tr><td>Search</td><td>Yes: type <b>sb</b> in the address bar, also offline</td></tr>
<tr><td>Works in Chrome, Firefox, Edge</td><td>Yes, plus Brave and Vivaldi</td></tr>
<tr><td>Reader view, saved article text</td><td>No. It saves the link, your note and tags</td></tr>
<tr><td>Phone app</td><td>No. The sheet opens in the Google Sheets app</td></tr>
<tr><td>Recommendations feed</td><td>No, on purpose</td></tr>
<tr><td>Price</td><td>Free, no paid plan</td></tr>
<tr><td>Where the data lives</td><td>A spreadsheet in your own Google Drive</td></tr>
</table></div>
<p>If you mainly used Pocket to read long articles on your phone, a read-later app such as Wallabag, Readwise Reader or Instapaper fits better. If you used it as a place to keep links you might need again, a sheet does that job well.</p>`],
      ['Why a spreadsheet cannot be shut down', '<p>With a hosted service, your list sits in a company’s database and you reach it through their app. When the company stops, both go away. With SheetBookmark the extension only writes rows. The list itself is an ordinary Google Sheets file. If the extension disappeared tomorrow, the file would still be there, readable and downloadable as Excel or CSV. The code is open source, so anyone can also keep the extension alive.</p>'],
      ['Start in two minutes', `<ol>
<li>Install from the <a href="${STORES.chrome}">Chrome Web Store</a>, <a href="${STORES.firefox}">Firefox Add-ons</a> or <a href="${STORES.edge}">Edge Add-ons</a>.</li>
<li>Click the toolbar button, then <b>Connect Google Sheets</b>.</li>
<li>Save a page. Add a note or a tag if you want one.</li>
</ol>
<p>Every step explained: <a href="save-bookmarks-to-google-sheets.html">How to save bookmarks to a Google Sheet</a>.</p>`],
      ['Bringing your old Pocket list', '<p>If you downloaded your Pocket export before it closed, you have a CSV file with the title, address, date and tags of every item. In Google Sheets choose <b>File → Import → Upload</b> and load the CSV as a new spreadsheet. Keep it in the same Drive folder as your SheetBookmark sheet, and you have the old list and the new saves side by side, both searchable with Ctrl+F.</p><p>Keep the old list in its own spreadsheet. The extension expects its own column names in the file it manages, and its address-bar search covers only the links it saved itself.</p>'],
    ],
    faq: [
      ['Is Pocket really gone?', 'Yes. Mozilla shut Pocket down on 8 July 2025 and removed the option to export saved items in October 2025.'],
      ['Is SheetBookmark a read-later app?', 'It is a bookmark manager. It keeps the link, a note and tags. It does not download the article text or offer a reader view.'],
      ['What does it cost?', 'Nothing. There is no paid plan and no server to pay for. The code is open source under AGPL-3.0.'],
      ['How does it compare with Raindrop.io?', `Raindrop.io is a polished hosted service with apps for every device and a paid plan. SheetBookmark has fewer features and no phone app, but your links stay in your own Google Drive. See the full comparison table on the comparison page.`],
      ['Can I use it without a Google account?', 'No. The sheet lives in Google Drive, so a Google account is needed.'],
    ],
  },
  {
    slug: 'install-in-brave-vivaldi-librewolf',
    image: ['sheet', 'Several browsers each write to their own tab in one Google Sheet of saved bookmarks'],
    nav: 'Install in Brave, Vivaldi, LibreWolf and others',
    article: true,
    title: 'Install SheetBookmark in Brave, Vivaldi, LibreWolf and other browsers',
    description:
      'SheetBookmark works beyond Chrome, Firefox and Edge. How to install it in Brave, Vivaldi, LibreWolf, Opera and other Chromium or Firefox based browsers, and what was tested.',
    lead:
      'SheetBookmark is published in three stores, and those three cover far more than three browsers. Any browser built on Chromium can install from the Chrome Web Store, and any browser built on Firefox can install from Firefox Add-ons. This page says which ones we have tested, and the one setting that some privacy browsers need.',
    answer:
      'Brave, Vivaldi, Opera, Arc and other Chromium browsers install SheetBookmark from the Chrome Web Store. LibreWolf, Waterfox, Zen and other Firefox-based browsers install it from Firefox Add-ons. Brave, Vivaldi and LibreWolf are tested. LibreWolf needs one cookie exception for Google to stay signed in.',
    sections: [
      ['Which browser, which store', `<div class="table-wrap"><table>
<tr><th>Browser</th><th>Install from</th><th>Status</th></tr>
<tr><td>Chrome</td><td><a href="${STORES.chrome}">Chrome Web Store</a></td><td>Supported</td></tr>
<tr><td>Microsoft Edge</td><td><a href="${STORES.edge}">Edge Add-ons</a></td><td>Supported</td></tr>
<tr><td>Firefox</td><td><a href="${STORES.firefox}">Firefox Add-ons</a></td><td>Supported</td></tr>
<tr><td>Brave</td><td><a href="${STORES.chrome}">Chrome Web Store</a></td><td>Tested</td></tr>
<tr><td>Vivaldi</td><td><a href="${STORES.chrome}">Chrome Web Store</a></td><td>Tested</td></tr>
<tr><td>LibreWolf</td><td><a href="${STORES.firefox}">Firefox Add-ons</a></td><td>Tested. Needs one setting, see below</td></tr>
<tr><td>Opera, Arc, Chromium and other Chromium-based browsers</td><td><a href="${STORES.chrome}">Chrome Web Store</a></td><td>Not tested yet. Needs Chromium 113 or newer</td></tr>
<tr><td>Waterfox, Zen, Floorp and other Firefox-based browsers</td><td><a href="${STORES.firefox}">Firefox Add-ons</a></td><td>Not tested yet. Needs a Firefox 140 base or newer</td></tr>
<tr><td>Safari, and any browser on a phone</td><td>—</td><td>Not supported</td></tr>
</table></div>
<p>“Tested” means we ran the extension in that browser through connecting, saving, renewing sign-in and restarting. “Not tested yet” means it should work because the browser shares the same engine, but nobody on the project has tried it. If you do, <a href="https://github.com/ShuckZ77/sheetbookmark/issues/new/choose">tell us how it went</a>.</p>`],
      ['Brave', `<ol>
<li>Open the <a href="${STORES.chrome}">Chrome Web Store page</a> in Brave and click <b>Add to Brave</b>.</li>
<li>Click the puzzle icon in the toolbar and pin SheetBookmark.</li>
<li>Click the SheetBookmark button, then <b>Connect Google Sheets</b>, and choose your Google account.</li>
</ol>
<p>Brave’s Shields do not need to be changed. The extension names this browser’s tab in your sheet by what it can detect. If the tab says “Chrome”, open the extension’s settings and type your own name, for example “Brave — Home”.</p>`],
      ['Vivaldi', `<ol>
<li>Open the <a href="${STORES.chrome}">Chrome Web Store page</a> in Vivaldi and click <b>Add to Chrome</b>. Vivaldi installs it for itself.</li>
<li>Click the extensions button at the end of the address bar and choose SheetBookmark, or pin it.</li>
<li>Click <b>Connect Google Sheets</b> and choose your Google account.</li>
</ol>
<p>Vivaldi presents itself to websites as Chrome, so the tab in your sheet may be named “Chrome”. To change it, open the extension’s settings and type your own name for this browser, for example “Vivaldi — Home”.</p>`],
      ['LibreWolf', `<ol>
<li>Open the <a href="${STORES.firefox}">Firefox Add-ons page</a> in LibreWolf and click <b>Add to Firefox</b>.</li>
<li>Click <b>Connect Google Sheets</b> and choose your Google account.</li>
<li>Let Google keep its sign-in cookie: open <b>Settings → Privacy &amp; Security → Cookies and Site Data → Manage Exceptions</b>, enter <code>https://accounts.google.com</code>, click <b>Allow</b>, then <b>Save Changes</b>.</li>
</ol>
<p>Step 3 matters. LibreWolf deletes all cookies each time it closes, so Google forgets you and the extension has to ask you to connect again after every restart. With the exception in place it stays connected. If you skip it, nothing is lost: links you save while signed out wait on your computer and upload when you connect.</p>
<p>If the tab in your sheet is named “Firefox” and you also use Firefox, type your own name for this browser in the extension’s settings, for example “LibreWolf — Home”.</p>`],
      ['Opera and other Chromium browsers', `<p>Open the <a href="${STORES.chrome}">Chrome Web Store page</a> and install from there. Opera, Arc and plain Chromium can all install Chrome extensions. We have not tested these ourselves yet, so if sign-in or saving misbehaves, please <a href="https://github.com/ShuckZ77/sheetbookmark/issues/new/choose">report it</a> with the browser’s name and version.</p>`],
      ['Using several browsers together', '<p>Connect the same Google account in each browser. They all find the same spreadsheet, and each one writes to its own tab. The popup and the address-bar search in any of them cover the links from all of them. If two browsers end up with the same tab name, give one of them its own name in the settings.</p>'],
    ],
    faq: [
      ['Is there a separate version for Brave or Vivaldi?', 'No. Brave and Vivaldi run the same extension as Chrome, installed from the Chrome Web Store, and it updates the same way.'],
      ['Why does LibreWolf ask me to connect after every restart?', 'LibreWolf deletes cookies when it closes, so Google no longer knows you are signed in. Add an exception that allows cookies for accounts.google.com and it stays connected.'],
      ['Does it work in Opera?', 'It should, because Opera can install extensions from the Chrome Web Store, but we have not tested it yet.'],
      ['Does it work on my phone?', 'No. The extension is for desktop browsers. You can open and edit your sheet in the Google Sheets app on any phone.'],
      ['Does it work in Safari?', 'No. There is no Safari version.'],
    ],
  },
];

const text = (fragment) => fragment.replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
const attr = (value) => value.replace(/&/g, '&amp;').replace(/"/g, '&quot;');
const BOOKMARK = '<svg viewBox="0 0 48 48" aria-hidden="true"><path fill="currentColor" d="M13 4h22a2.5 2.5 0 0 1 2.5 2.5V44l-13.5-9L10.5 44V6.5A2.5 2.5 0 0 1 13 4z"/><g fill="#fdfcf9"><rect x="16.5" y="10" width="6.5" height="6.5" rx="1.2"/><rect x="25.5" y="10" width="6.5" height="6.5" rx="1.2"/><rect x="16.5" y="19" width="6.5" height="6.5" rx="1.2"/><rect x="25.5" y="19" width="6.5" height="6.5" rx="1.2"/></g></svg>';
const ICON = `<link rel="icon" type="image/svg+xml" href='data:image/svg+xml,<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48"><path fill="%23047857" d="M13 4h22a2.5 2.5 0 0 1 2.5 2.5V44l-13.5-9L10.5 44V6.5A2.5 2.5 0 0 1 13 4z"/></svg>' />`;

const CSS = `
:root{
  --paper:#fdfcf9; --card:#ffffff;
  --ink:#1a2d4f; --ink-soft:#51617d; --ink-faint:#5f6e88;
  --blue:#1d4ed8; --blue-soft:#eaf0fd;
  --green:#047857; --green-soft:#e8f5ef;
  --line:rgba(26,45,79,.09); --line-strong:rgba(26,45,79,.18);
  --grid:rgba(26,45,79,.05);
  --serif:"Iowan Old Style","Palatino Linotype",Palatino,Georgia,serif;
}
*{box-sizing:border-box;margin:0}
html{scroll-behavior:smooth}
body{
  font:16px/1.68 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;color:var(--ink);
  background:linear-gradient(var(--grid) 1px,transparent 1px),linear-gradient(90deg,var(--grid) 1px,transparent 1px),var(--paper);
  background-size:32px 32px,32px 32px,auto;
}
.wrap{max-width:760px;margin:0 auto;padding:0 24px}
a{color:var(--blue);text-decoration:none}
a:hover{text-decoration:underline}
h1,h2{font-family:var(--serif);font-weight:600;letter-spacing:-.01em}
nav{position:sticky;top:0;z-index:10;background:rgba(253,252,249,.9);backdrop-filter:blur(10px);border-bottom:1px solid var(--line)}
.nav-inner{max-width:1020px;display:flex;align-items:center;justify-content:space-between;gap:16px;padding-top:13px;padding-bottom:13px}
.brand{display:flex;align-items:center;gap:10px;font-weight:700;font-size:17px;color:var(--ink)}
.brand:hover{text-decoration:none}
.brand svg{width:25px;height:25px;color:var(--green)}
.nav-links{display:flex;align-items:center;gap:22px;font-size:14.5px;font-weight:500}
.nav-links a{color:var(--ink-soft)}
.nav-links a:hover{color:var(--blue);text-decoration:none}
@media(max-width:680px){.nav-links{flex:1;min-width:0;gap:16px;overflow-x:auto;white-space:nowrap;scrollbar-width:none;font-size:13.5px}.nav-links::-webkit-scrollbar{display:none}}
header{padding:48px 0 0}
.crumb{font-size:13.5px;color:var(--ink-faint);margin-bottom:14px}
.crumb a{color:var(--ink-faint)}
h1{font-size:clamp(28px,4.2vw,40px);line-height:1.15}
.lead{color:var(--ink-soft);font-size:17.5px;margin:16px 0 0}
.answer{margin:26px 0 0;padding:16px 20px;background:var(--green-soft);border-left:3px solid var(--green);border-radius:0 9px 9px 0;font-size:15.5px}
.answer b{color:var(--green)}
.shot{display:block;width:100%;max-width:560px;height:auto;margin:30px auto 0;border-radius:14px;box-shadow:0 16px 40px rgba(4,60,45,.2)}
h2{font-size:25px;line-height:1.25;margin:46px 0 14px}
main p,main ul,main ol{margin:0 0 14px}
main ul,main ol{padding-left:22px}
main li{margin-bottom:7px}
code{font:13.5px ui-monospace,Consolas,monospace;background:var(--blue-soft);padding:2px 6px;border-radius:5px}
.steps{list-style:none;padding:0;counter-reset:step}
.steps li{counter-increment:step;position:relative;background:var(--card);border:1px solid var(--line-strong);border-radius:10px;padding:15px 20px 15px 62px;margin-bottom:10px}
.steps li::before{content:counter(step);position:absolute;left:18px;top:15px;width:28px;height:28px;border-radius:50%;background:var(--green);color:#fff;font-weight:700;font-size:14px;display:grid;place-items:center}
.steps b.t{display:block;font-size:16px}
.steps span{color:var(--ink-soft);font-size:15px}
.table-wrap{overflow-x:auto;margin:0 0 14px;border:1px solid var(--line-strong);border-radius:10px;background:var(--card)}
table{border-collapse:collapse;width:100%;font-size:14.5px}
th,td{text-align:left;padding:10px 16px;border-bottom:1px solid var(--line);vertical-align:top}
tr:last-child td{border-bottom:0}
th{font-size:12.5px;text-transform:uppercase;letter-spacing:.04em;color:var(--ink-faint)}
details{background:var(--card);border:1px solid var(--line);border-radius:9px;padding:15px 20px;margin-bottom:9px}
summary{cursor:pointer;font-weight:600;font-size:15.5px;list-style:none;display:flex;justify-content:space-between;gap:12px}
summary::-webkit-details-marker{display:none}
summary::after{content:"+";color:var(--blue);font-weight:700}
details[open] summary::after{content:"–"}
details p{margin:10px 0 0;font-size:14.5px;color:var(--ink-soft)}
summary:focus-visible,a:focus-visible{outline:2px solid var(--blue);outline-offset:2px}
.get{margin:44px 0 0;padding:24px;background:var(--card);border:1px solid var(--green);border-radius:12px;box-shadow:0 12px 30px rgba(4,120,87,.1)}
.get h2{margin:0 0 6px;font-size:22px}
.get p{color:var(--ink-soft);margin:0 0 16px}
.btns{display:flex;flex-wrap:wrap;gap:10px}
.btn{display:inline-block;background:var(--green);color:#fff;font-weight:650;font-size:15px;padding:11px 18px;border-radius:9px}
.btn:hover{text-decoration:none;background:#036249}
.btn.alt{background:none;color:var(--ink);border:1px solid var(--line-strong)}
.btn.alt:hover{background:none;border-color:var(--blue);color:var(--blue)}
.more{list-style:none;padding:0}
.more li{margin-bottom:6px}
footer{border-top:1px solid var(--line);margin-top:56px;padding:26px 0 38px;font-size:14px;color:var(--ink-faint)}
footer a{margin-right:16px;white-space:nowrap}
footer div div{margin-top:8px}
@media(prefers-reduced-motion:reduce){html{scroll-behavior:auto}}
`;

function page(guide) {
  const url = `${SITE}${guide.slug}.html`;
  const ld = [
    guide.article
      ? { '@context': 'https://schema.org', '@type': 'Article', headline: guide.title, description: guide.description, dateModified: UPDATED, datePublished: UPDATED, mainEntityOfPage: url, image: `${SITE}img/${guide.image[0]}.png`, author: { '@type': 'Person', name: 'ShuckZ77', url: 'https://github.com/ShuckZ77' } }
      : { '@context': 'https://schema.org', '@type': 'HowTo', name: guide.howTo, description: guide.description, image: `${SITE}img/${guide.image[0]}.png`, totalTime: 'PT2M', tool: [{ '@type': 'HowToTool', name: 'SheetBookmark browser extension (free)' }, { '@type': 'HowToTool', name: 'A Google account' }], step: guide.steps.map(([name, body], i) => ({ '@type': 'HowToStep', position: i + 1, name, text: text(body), url: `${url}#step-${i + 1}` })) },
    { '@context': 'https://schema.org', '@type': 'FAQPage', mainEntity: guide.faq.map(([q, a]) => ({ '@type': 'Question', name: q, acceptedAnswer: { '@type': 'Answer', text: text(a) } })) },
    { '@context': 'https://schema.org', '@type': 'BreadcrumbList', itemListElement: [{ '@type': 'ListItem', position: 1, name: 'SheetBookmark', item: SITE }, { '@type': 'ListItem', position: 2, name: guide.nav, item: url }] },
  ];
  const others = GUIDES.filter((g) => g !== guide);
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<meta name="color-scheme" content="light" />
<title>${guide.title}</title>
<meta name="description" content="${attr(guide.description)}" />
<link rel="canonical" href="${url}" />
<meta property="og:type" content="article" />
<meta property="og:site_name" content="SheetBookmark" />
<meta property="og:title" content="${attr(guide.title)}" />
<meta property="og:description" content="${attr(guide.description)}" />
<meta property="og:url" content="${url}" />
<meta property="og:image" content="${SITE}preview.png" />
<meta name="twitter:card" content="summary_large_image" />
${ICON}
${ld.map((item) => `<script type="application/ld+json">\n${JSON.stringify(item)}\n</script>`).join('\n')}
<style>${CSS}</style>
</head>
<body>

<nav><div class="wrap nav-inner">
  <a class="brand" href="./">${BOOKMARK}SheetBookmark</a>
  <div class="nav-links"><a href="./">Home</a><a href="./#try">Try it</a><a href="./#guides">Guides</a><a href="changelog.html">What’s new</a><a href="compare.html">Compare</a><a href="https://github.com/ShuckZ77/sheetbookmark">GitHub</a></div>
</div></nav>

<header class="wrap">
  <p class="crumb"><a href="./">SheetBookmark</a> › Guides</p>
  <h1>${guide.title}</h1>
  <p class="lead">${guide.lead}</p>
  <p class="answer"><b>Short answer:</b> ${guide.answer}</p>
</header>

<div class="wrap"><img class="shot" src="img/${guide.image[0]}.png" width="810" height="800" alt="${attr(guide.image[1])}" /></div>

<main class="wrap">
${guide.steps ? `  <h2 id="steps">Step by step</h2>
  <ol class="steps">
${guide.steps.map(([name, body], i) => `    <li id="step-${i + 1}"><b class="t">${name}</b><span>${body}</span></li>`).join('\n')}
  </ol>
` : ''}${guide.sections.map(([heading, body]) => `  <h2>${heading}</h2>\n  ${body}`).join('\n')}

  <section id="faq">
  <h2>Common questions</h2>
${guide.faq.map(([q, a]) => `  <details><summary>${q}</summary><p>${a}</p></details>`).join('\n')}
  </section>

  <div class="get">
    <h2>Get SheetBookmark</h2>
    <p>Free and open source. No account besides your Google account, no server, no tracking.</p>
    <div class="btns">
      <a class="btn" href="${STORES.chrome}">Add to Chrome</a>
      <a class="btn" href="${STORES.firefox}">Add to Firefox</a>
      <a class="btn" href="${STORES.edge}">Add to Edge</a>
      <a class="btn alt" href="./#try">Try the demo first</a>
    </div>
  </div>

  <h2>More guides</h2>
  <ul class="more">
${others.map((g) => `    <li><a href="${g.slug}.html">${g.title}</a></li>`).join('\n')}
    <li><a href="compare.html">SheetBookmark compared with Raindrop.io, floccus, Pocket and browser sync</a></li>
  </ul>
</main>

<footer><div class="wrap">
  <span>SheetBookmark — no server, no tracking, your sheet. Updated ${UPDATED}.</span>
  <div>
    <a href="./">Home</a><a href="changelog.html">What’s new</a><a href="compare.html">Compare</a><a href="PRIVACY.html">Privacy</a><a href="https://github.com/ShuckZ77/sheetbookmark">GitHub</a>
  </div>
</div></footer>

</body>
</html>
`;
}

for (const guide of GUIDES) {
  await writeFile(path.join(docs, `${guide.slug}.html`), page(guide));
  console.log(`docs/${guide.slug}.html`);
}
