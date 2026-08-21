/**
 * Shared helpers for the gsc opencli plugin.
 *
 * Google Search Console is a Boq app: every report page server-renders its
 * data into AF_initDataCallback script blocks ("ds:N"). The core primitive is
 * therefore: fetch a report URL with the session cookies (in page context),
 * parse the ds blocks out of the HTML, and decode the protobuf-style nested
 * arrays. Reports whose labels are localized client-side (indexing reasons,
 * links, crawl stats) are read from the rendered DOM instead.
 */
import { AuthRequiredError, CommandExecutionError } from '@jackwener/opencli/errors';
import type { IPage } from '@jackwener/opencli/registry';

export const GSC_ORIGIN = 'https://search.google.com';

/**
 * In-page helper library, prepended to every evaluate() script.
 * Must stay self-contained (serialized into the page context).
 */
export const PAGE_HELPERS = `
function __gscParseDs(html) {
  const out = {};
  const re = /AF_initDataCallback\\(\\{key: '(ds:\\d+)'[^]*?data:/g;
  let m;
  while ((m = re.exec(html))) {
    const start = re.lastIndex;
    const end = html.indexOf(', sideChannel', start);
    if (end < 0) continue;
    try { out[m[1]] = JSON.parse(html.slice(start, end)); } catch (e) {}
  }
  return out;
}

async function __gscFetchDs(path) {
  const res = await fetch(path, { credentials: 'include' });
  const html = await res.text();
  const ds = __gscParseDs(html);
  return { status: res.status, ds, blockCount: Object.keys(ds).length };
}

function __gscFindTable(ds, label) {
  let best = null;
  for (const v of Object.values(ds)) {
    const s = JSON.stringify(v);
    if (s.includes('"' + label + '"')) {
      if (!best || s.length > JSON.stringify(best).length) best = v;
    }
  }
  return best;
}

// Metric cells carry a tag int at index 8 or 16; the value is the first
// other number in the cell (clicks/impressions at index 1, ctr/position
// at the tail).
function __gscCellValue(cell) {
  if (!Array.isArray(cell)) return null;
  for (let i = 1; i < cell.length; i++) {
    if (typeof cell[i] === 'number' && i !== 8 && i !== 16) return cell[i];
  }
  return null;
}

// Dimension cells hold the key as the first string anywhere in the cell
// (query at 0, page URL at 40, ...) or as a dict {tableId: [value]}.
function __gscCellKey(cell) {
  if (!Array.isArray(cell)) return null;
  for (const v of cell) {
    if (typeof v === 'string') return v;
    if (v && typeof v === 'object' && !Array.isArray(v)) {
      const first = Object.values(v)[0];
      if (Array.isArray(first)) {
        const val = first.find((x) => x != null);
        if (val != null) return String(val);
      }
    }
  }
  return null;
}

// A search-analytics table block: table[1][0] = rows, each row[0] =
// [dimensionCell, clicksCell, impressionsCell, ctrCell, positionCell].
function __gscDecodeRows(table) {
  const rows = (table && table[1] && table[1][0]) || [];
  return rows.map((r) => {
    const cells = r[0] || [];
    const nums = cells.slice(1).map(__gscCellValue);
    return {
      key: __gscCellKey(cells[0]),
      clicks: nums[0],
      impressions: nums[1],
      ctr: nums[2],
      position: nums[3],
    };
  });
}

// Find the daily time-series block: rows of [timestampMs, [m1, m2, ...]].
// metricCount selects between performance (4 metrics) and indexing (3).
function __gscDailySeries(ds, metricCount) {
  for (const v of Object.values(ds)) {
    if (!Array.isArray(v) || !Array.isArray(v[1])) continue;
    const rows = Array.isArray(v[1][0]) ? v[1][0] : null;
    if (!rows || rows.length < 2) continue;
    const ok = rows.every(
      (r) =>
        Array.isArray(r) &&
        typeof r[0] === 'number' &&
        r[0] > 1e12 &&
        Array.isArray(r[1]) &&
        r[1].length === metricCount &&
        r[1].every((x) => x == null || typeof x === 'number')
    );
    if (ok) return rows.map((r) => ({ ts: r[0], values: r[1] }));
  }
  return null;
}

// Property list: scan all blocks for rows [resourceId, ..., displayName].
function __gscProperties(ds) {
  const props = [];
  const seen = new Set();
  const walk = (v) => {
    if (!Array.isArray(v)) return;
    if (
      typeof v[0] === 'string' &&
      /^(https?:\\/\\/|sc-domain:)/.test(v[0]) &&
      v.length >= 5 &&
      typeof v[v.length - 1] === 'string'
    ) {
      if (!seen.has(v[0])) {
        seen.add(v[0]);
        props.push({ property: v[0], name: v[v.length - 1] });
      }
      return;
    }
    for (const x of v) walk(x);
  };
  for (const v of Object.values(ds)) walk(v);
  return props;
}

// Read all rendered DOM tables with a nearby section heading.
function __gscDomTables(maxRows) {
  const tables = [...document.querySelectorAll('table')].filter((t) => t.offsetParent);
  return tables.map((t) => {
    let heading = null;
    let el = t.closest('div');
    for (let hops = 0; el && hops < 8 && !heading; hops++, el = el.parentElement) {
      const h = el.querySelector('h1,h2,h3,h4,[role="heading"]');
      if (h && h.innerText.trim()) heading = h.innerText.trim().replace(/\\s+/g, ' ').slice(0, 80);
    }
    const rows = [...t.rows].map((r) =>
      [...r.cells].map((c) => c.innerText.trim().replace(/\\s+/g, ' '))
    );
    // Headerless tables (crawl stats, links) put data in the first row —
    // treat it as a header only when no cell after the first looks numeric.
    const looksLikeData = (rows[0] || []).slice(1).some((c) => /^[\\d,.]+\\s*(%|[KMG]B?)?$/.test(c));
    const headers = looksLikeData ? [] : rows[0] || [];
    const body = looksLikeData ? rows : rows.slice(1);
    return { heading, headers, rows: body.slice(0, maxRows || 1000) };
  });
}

function __gscSleep(ms) { return new Promise((r) => setTimeout(r, ms)); }
`;

/** Run an async script in the page with the helper library prepended. */
export async function evalInPage<T>(page: IPage, body: string): Promise<T> {
  // Everything inside one IIFE expression — evaluate() may wrap the script,
  // so top-level function declarations are not safe.
  return page.evaluate<T>(`(async () => {${PAGE_HELPERS}\n${body}})()`);
}

export interface GscProperty {
  property: string;
  name: string;
}

export async function listProperties(page: IPage): Promise<GscProperty[]> {
  const result = await evalInPage<{ status: number; blocks: number; where: string; props: GscProperty[] }>(
    page,
    `try {
       const r = await __gscFetchDs('https://search.google.com/search-console');
       return { status: r.status, blocks: r.blockCount, where: location.origin + location.pathname,
                props: r.blockCount ? __gscProperties(r.ds) : [] };
     } catch (e) {
       return { status: -1, blocks: 0, where: location.origin + location.pathname + ' [' + e + ']', props: [] };
     }`
  );
  if (!result.props.length) {
    throw new AuthRequiredError(
      'search.google.com',
      `No Search Console properties found — make sure you are logged in to Google in Chrome. ` +
        `(debug: page=${result.where}, fetch status=${result.status}, ds blocks=${result.blocks})`
    );
  }
  return result.props;
}

/**
 * Resolve --property: exact match, substring match, or the only property.
 * Accepts full resource ids ("https://example.com/", "sc-domain:example.com")
 * or any substring ("example").
 */
export async function resolveProperty(page: IPage, kwargs: Record<string, unknown>): Promise<string> {
  const wanted = kwargs.property ? String(kwargs.property) : null;
  const props = await listProperties(page);
  if (!wanted) {
    if (props.length === 1) return props[0].property;
    throw new CommandExecutionError(
      `Multiple properties — pass --property. Available: ${props.map((p) => p.property).join(', ')}`
    );
  }
  const match =
    props.find((p) => p.property === wanted) ||
    props.find((p) => p.property.includes(wanted) || p.name.includes(wanted));
  if (!match) {
    throw new CommandExecutionError(
      `Unknown property "${wanted}". Available: ${props.map((p) => p.property).join(', ')}`
    );
  }
  return match.property;
}

/** Navigate and give the SPA time to render, then poll for a condition. */
export async function gotoAndWait(
  page: IPage,
  url: string,
  readyJs: string,
  timeoutMs = 20000
): Promise<void> {
  await page.goto(url, { settleMs: 1500 });
  const ok = await evalInPage<boolean>(
    page,
    `const deadline = Date.now() + ${timeoutMs};
     while (Date.now() < deadline) {
       try { if (${readyJs}) return true; } catch (e) {}
       await __gscSleep(400);
     }
     return false;`
  );
  if (!ok) {
    throw new CommandExecutionError(
      `Search Console page did not render in time (${url}). Are you logged in?`
    );
  }
}

export function pctOrNull(v: unknown): number | null {
  return typeof v === 'number' ? Math.round(v * 10000) / 100 : null;
}

export function round2(v: unknown): number | null {
  return typeof v === 'number' ? Math.round(v * 100) / 100 : null;
}

export function isoDate(ts: number): string {
  return new Date(ts).toISOString().slice(0, 10);
}
