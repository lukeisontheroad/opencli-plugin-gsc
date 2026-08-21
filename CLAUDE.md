# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this is

An [OpenCLI](https://github.com/jackwener/opencli) plugin exposing Google Search Console as CLI commands (`opencli gsc <command>`). It scrapes the GSC web UI through the user's logged-in Chrome session via OpenCLI's Browser Bridge — no Google API, no OAuth. That is the point of the project, and also why commands break when Google changes the UI.

## Commands

There is no build script, test suite, or linter. The OpenCLI host transpiles the `.ts` files to `.js` (esbuild) at plugin install time — the `.js` files sitting next to the sources are that output and are gitignored.

```sh
# install/refresh the plugin from this working copy (re-transpiles)
opencli plugin install file:///Users/lukas/Projects/opencli-plugin-gsc
opencli plugin update gsc            # after edits, if already installed

# verify a change: run the real command (needs Chrome + Browser Bridge
# extension + a Google account with Search Console access)
opencli gsc sites
opencli gsc performance --by query --days 28
opencli gsc audit -f json
```

There is no way to test without a live logged-in Chrome and a real Search Console property.

## Architecture

Every `*.ts` file except `_common.ts` is one self-registering command: it calls `cli({...})` from `@jackwener/opencli/registry` at module load, with `strategy: Strategy.COOKIE` on `search.google.com`. Adding a command = adding one file that follows this pattern; there is no central command index.

All scraping logic lives in `_common.ts`, which matters because of how code reaches the page:

- `PAGE_HELPERS` is a **string of JavaScript** prepended to every `page.evaluate()` call by `evalInPage()`. It must stay self-contained (it is serialized into the page context) and everything runs inside one async IIFE — top-level function declarations in command scripts are not safe. Regex literals inside the string need double-escaped backslashes.
- Commands pass script *bodies* as strings and interpolate arguments with `JSON.stringify(...)` — keep that pattern; raw string interpolation into page scripts is an injection hazard and breaks on quotes.

Two data-extraction strategies, chosen per report:

1. **Server-rendered `ds` blocks** (performance, property list, indexing totals). GSC is a Boq app: report pages embed data in `AF_initDataCallback({key: 'ds:N', ...})` script blocks. `__gscFetchDs` fetches a report URL with session cookies in page context and `__gscParseDs` extracts the blocks. Decoding is heuristic shape-matching, not fixed indices: `__gscDailySeries` finds time series by row shape (`timestamp > 1e12` + metric count — 4 for performance, 3 for indexing), `__gscCellValue`/`__gscCellKey` skip protobuf tag ints at cell indices 8/16. This makes decoding somewhat resilient to Google reshuffling block numbers, so prefer extending the heuristics over hard-coding `ds:` keys or array indices.
2. **Rendered DOM** (indexing reasons, sitemaps, links, CWV, crawl stats) — used where labels are localized client-side. `gotoAndWait()` navigates and polls a readiness JS expression; `__gscDomTables` grabs visible tables and guesses header-vs-data rows.

Where a target URL contains an opaque protobuf token that cannot be constructed (indexing drilldown, URL inspection), the command drives the UI instead: `indexing-urls.ts` synthesizes clicks on the reason row, `inspect.ts` types into the search box and dispatches Enter key events.

Known fragility to keep in mind when editing:

- Several commands match **English UI strings** ("Reason", "URL is on Google", "poor", "Total crawl requests") — a non-English Google account language breaks them.
- `links.ts` and `crawl-stats.ts` classify tables by **fixed position** among non-empty tables; a hidden or empty table silently shifts all section labels.
- In `performance.ts`, `BREAKDOWNS` has no `date` entry — the `by === 'date'` branch must keep returning before `breakdown.label` is touched.

Errors use the OpenCLI hierarchy (`AuthRequiredError`, `CommandExecutionError`, `EmptyResultError`, `ArgumentError` from `@jackwener/opencli/errors`); failure messages should list what *is* available (existing properties, reason names) the way `resolveProperty` and `indexing-urls` do.
