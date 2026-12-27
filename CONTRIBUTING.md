# Contributing to SheetBookmark

This project grows by collaboration — improvements belong here, not in private forks.

- **Found a bug?** [Open an issue](https://github.com/ShuckZ77/sheetbookmark/issues/new/choose) —
  the extension's options page → Support → *Report a problem* pre-fills the useful details.
- **Have an idea?** Open an issue first so we can shape it together before you build.
- **Sending a PR?** Keep it small and focused. `npm test` must stay green (141 tests, no
  browser needed), `npm run build` must produce both targets, and new behavior needs a test.
  Style: match the surrounding code; no new dependencies (the zero-dependency build is a feature).
- **Ground rules:** the column names the extension writes (`timestamp`, `id`, `folder`, `browser`,
  `profile`, `os`, `source`, `title`, `url`, `note`) are frozen. Rows are found by header name, so
  users may reorder columns and add their own; new data goes in new columns, never in old ones.
  No telemetry, no new permissions without discussion — the privacy posture is the product.

Licensed **AGPL-3.0**: use it, learn from it, build on it — and share your improvements
openly, with attribution. That is the deal that keeps this project worth contributing to.

Found a security problem? Please report it privately: see [SECURITY.md](SECURITY.md).
