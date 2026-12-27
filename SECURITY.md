# Security policy

## Reporting a problem

Please report security problems privately, not in a public issue:

**[Open a private security report](https://github.com/ShuckZ77/sheetbookmark/security/advisories/new)**

Say what you found, how to reproduce it, and which version and browser you used. You will get a reply within a few days. Once a fix is released, you are credited in the release notes unless you prefer not to be.

## Supported versions

Only the latest version in the browser stores receives fixes. Browsers update extensions automatically.

## What the extension can reach

Knowing the limits helps when judging a report.

- **Google Drive:** only the one spreadsheet the extension created. It uses Google's `drive.file` permission, and Google enforces that limit.
- **Sign-in:** a short-lived access token from Google, kept in the browser's session storage. There is no client secret and no refresh token.
- **Servers:** none. The extension talks only to Google's sign-in, Drive and Sheets addresses.
- **Web pages:** no content scripts. When you open the popup, it reads the current page's description and your selected text to pre-fill the note.
- **Open tabs:** read only if you use "Save all open tabs" and allow the optional permission.

## In scope

- Anything that lets a web page or another extension read or change a user's saved links or token
- Data sent anywhere other than Google
- Spreadsheet content that runs as a formula or script when it should be plain text

## Out of scope

- Problems that need a browser or computer that is already compromised
- The security of Google Sheets, Google Drive or the browser itself
