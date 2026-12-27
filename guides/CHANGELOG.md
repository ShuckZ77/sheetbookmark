# Changelog

## 2.0.0 — the first release after 1.0.3

Everything below this entry, from 1.0.4 to 1.3.0, ships together as 2.0.0, with a design pass.

- **Stay signed in** with several Google accounts (1.0.4).
- **Find it:** address-bar search (`sb`), tags, Export my browser bookmarks (1.1.0).
- **Save faster:** right-click save, Alt+Shift+S, save all open tabs (1.2.0).
- **Data safety:** rows follow the header row, each computer gets its own tab, large
  libraries export in parts, a sheet in Drive's trash is reported (1.3.0).
- **Design:** the popup fits the browser's height limit; faint text is readable; the save
  button confirms at full strength and the new row lands with a green wash; rows no longer
  re-animate while you search; notes show in the list; loading shows placeholder rows.
- New name: SheetBookmark: Bookmark Manager in Sheets. The screens say "upload", not "sync".
- **Name this browser.** Changing the profile label now renames this browser's tab in the
  sheet as well, so "Firefox — Home PC" and "Chrome — Office" are easy to tell apart.
- **One clear button.** On a saved page it reads "✓ Saved", and turns into "Save changes" the
  moment you edit the note or tags. Enter saves too.
- **Save feedback you can see.** A bright band crosses the Save button once and the saved row
  lands with a green wash, for a new save and for saved changes.
- **Firefox:** "Save all open tabs" asks for the tabs permission as the first action of the
  click, and declares the optional "browsing activity" consent that Mozilla requires for it.
- **Smart tag suggestions.** For a page you have not saved yet, the popup offers tags that fit
  it: tags you used on the same site, your tags that its title mentions, a common tag for a
  well-known site, and the site's name. No AI and no network: it works from your own saved
  links and a small built-in table.
- **Optional browser star.** A setting, off by default, also adds a browser bookmark when you
  save with the SheetBookmark button.

## 1.3.0 — data safety

- **Rows follow the header.** Every read and write now goes by the header row's column
  names, not fixed positions. You can move columns or add your own (status, rating…) and
  later saves still land under the right headers. A cleared header row is put back; a tab
  that lost a needed column is not written into, and the bookmark waits.
- **Two computers no longer share a tab by accident.** Joining a sheet that already has a
  tab with this browser's name asks once whether it is this browser's tab or another
  computer's; "another computer" gets its own tab ("Chrome — Windows 2"). Reconnecting
  after Disconnect recognises its own tab without asking.
- **Large libraries export in parts** of 2,000, each uploaded before the next, and the
  waiting list and the saved-list are written together, so a full browser storage can no
  longer leave bookmarks marked saved but never uploaded.
- **A sheet in Drive's trash is reported** in the popup, with a link to the trash.

## 1.2.0 — save faster

- **Right-click save.** "Save link to SheetBookmark" on any link, and "Save this page" on a
  page. Text you selected first becomes the note. (Chrome and Edge do not report a link's
  text, so there the address is used as the title.)
- **Keyboard shortcut.** Alt+Shift+S saves the page you are on. Change the keys in your
  browser's extension shortcut settings.
- **Save all open tabs.** One click in the popup saves every tab in the window, skips pages
  already saved, and tags the set (for example `#tabs-2026-12-27`) so you can find it again.
  The permission to read tab addresses is asked for on that first click, never at install.
- Quick saves answer on the toolbar icon: ✓ saved, ! not saved.
- The `source` column gains the values `menu`, `shortcut` and `tabs`.

## 1.1.0 — find it

- **Address-bar search.** Type `sb`, a space and a few words to find any saved link, from
  any browser's tab. It searches the copy on your device, so it is instant and works offline.
- **Tags.** A tag box under the note, with suggestions from tags you used before. Tags are
  stored in the note as `#words`, so the sheet's columns do not change. Filter by tag in the
  popup, or type `sb #tag` in the address bar.
- **Export my browser bookmarks.** A button in settings copies the bookmarks already in this
  browser into your sheet, skipping any that are there. Messages now say "exported" for
  browser → sheet.
- **New name:** SheetBookmark: Bookmark Manager in Sheets.
- A one-time "Rate it" line after 20 saves and a week of use. It never appears again.
- An optional form can open when the extension is removed (off until an address is set).
- Wording: the screens now say "upload" where they said "sync", because the extension saves
  links to the sheet and does not mirror edits and deletions.

## 1.0.5 — small safe fixes

- **Disconnect really clears local data** (saved-URL list and cached rows), as the privacy
  policy says. Bookmarks still waiting to upload are kept and upload when you reconnect.
- **Notes on already-saved pages**: the popup shows the saved note and the button updates it.
- **The newest bookmarks always show** in the popup, even above 5,000 rows.
- **Hint next to Connect** about the checkbox on Google's screen.
- **Timestamps use your local time** with its UTC offset. Older rows keep +05:30.
- Reset warns when bookmarks not yet uploaded would be deleted.
- The settings page no longer squeezes the Connect button off the edge in a narrow window.
- Privacy policy lists the local copy of rows and the error log.

## 1.0.4 — stays signed in

- **Several Google accounts no longer sign you out.** The account that owns the sheet is
  remembered on this device and named in every silent renewal. Existing users sign in once more.
- **Choosing the wrong account never forgets your sheet**; the message names the right account.
- Connect always offers the account chooser when no account is known yet.
- A dropped network is retried and no longer shown as "signed out".
- Failed renewals record their reason in Copy diagnostics.
- Connecting to a new, empty sheet imports your existing bookmarks again.
- A sign-in that expires mid-upload no longer duplicates rows.
- Minimum Chrome raised to 113.
- Store packages can be built on Windows, without a `zip` command.

## 1.0.3 — hardening release

A deep three-lens audit (sync engine, UI, security) after the first real-user report.
Every finding fixed; nothing deferred.

### Authentication (the bug your friend hit)
- **Consent checkbox skipped → 403.** Google's consent screen shows the Drive scope as an
  optional checkbox; skipping it returned a permission-less token that 403'd on first use.
  We now verify the granted scope at sign-in and, if it's missing, reject with the exact
  instruction ("tick the checkbox … then Continue").
- **403 self-heals**: a missing/revoked scope now surfaces as "sign in again" (with the
  bookmark preserved), not a dead-end error.
- **Single-flight sign-in**: concurrent auth (retry alarm + popup) no longer opens two
  consent windows or flashes a false "signed out" badge.
- Minimum Chrome raised to 106 (below that, `launchWebAuthFlow` promises don't exist).

### Sync correctness
- **"Get bookmarks from other browsers" no longer duplicates everything** into your tab
  (the import echo is now suppressed).
- **The popup no longer collapses to a single row for 60s after a save.**
- **Large imports can't double-append** on a mid-flush network blip (per-chunk queue removal).
- **A sheet deleted in Drive** cleanly drops the connection (bookmarks kept, queued) instead
  of failing forever; reconnecting re-imports your tree.
- **Sync back to "Instantly"** works again (it was wrongly rejected as an unknown mode).
- **Notes**: edits to a still-uploading bookmark, or made during a sync, are no longer lost;
  a renamed tab gives a clear "refresh and try again" instead of a raw API error.
- Offline/rate-limited actions now say "queued, will sync automatically" — never "failed".
- Dropped `si`/`spm` from tracking-param stripping (they're real content params on some
  sites and were wrongly deduping different pages together).
- Dedupe memory raised to 100k URLs.

### Privacy & security
- **Reads less.** The note pre-fill no longer reads page body text, site name, or word
  count — only the meta description and your current selection, only when you open the
  popup on a page. Privacy policy and site wording corrected to match exactly.
- Error journal scrubbing broadened (emails, Bearer tokens, markdown-fence breakout).
- Row cache bounded so a bloated shared sheet can't exhaust storage.

### Reliability
- Offline list-load, hand-added rows, note-button state, timestamp sorting, and several
  silent-failure paths now show clear feedback instead of a blank or misleading state.
