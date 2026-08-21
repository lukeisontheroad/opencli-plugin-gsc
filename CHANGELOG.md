# Changelog

All notable changes to this project are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [0.1.0] - 2026-08-21

Initial release.

### Added

- `sites` — list Search Console properties for the logged-in account.
- `performance` — clicks, impressions, CTR and position by query, page,
  country, device, search appearance or date.
- `indexing` — indexed/not-indexed totals plus the "why pages aren't indexed"
  reason table.
- `indexing-urls` — URLs affected by a single not-indexed reason.
- `sitemaps` — submitted sitemaps with status and discovered-page counts.
- `links` — links report: external/internal top pages, linking sites, anchor
  text (UI-only data, not available from the official API).
- `cwv` — Core Web Vitals URL counts by status for mobile and desktop.
- `crawl-stats` — crawl totals and breakdowns by response, purpose, file type
  and Googlebot type (requires owner permission).
- `inspect` — URL inspection verdict for a single URL.
- `audit` — one-shot site health audit combining indexing, sitemaps and Core
  Web Vitals into a single JSON result.

[0.1.0]: https://github.com/lukeisontheroad/opencli-plugin-gsc/releases/tag/v0.1.0
