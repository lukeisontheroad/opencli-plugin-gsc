/**
 * Drill into one "why pages aren't indexed" reason and list the affected URLs.
 *
 * The drilldown is reached by clicking the reason row (the item_key in the
 * URL is an opaque protobuf token, so we drive the UI instead of guessing it).
 */
import { cli, Strategy } from '@jackwener/opencli/registry';
import { CommandExecutionError, EmptyResultError } from '@jackwener/opencli/errors';
import { evalInPage, gotoAndWait, resolveProperty } from './_common.js';

cli({
  site: 'gsc',
  name: 'indexing-urls',
  access: 'read',
  description: 'List URLs affected by one not-indexed reason (e.g. "Soft 404")',
  example: 'opencli gsc indexing-urls "Soft 404"',
  domain: 'search.google.com',
  strategy: Strategy.COOKIE,
  navigateBefore: 'https://search.google.com/search-console',
  args: [
    { name: 'reason', positional: true, required: true, help: 'Reason name or substring (case-insensitive), e.g. "noindex", "Soft 404"' },
    { name: 'property', help: 'Property (resource id or substring); default when only one exists' },
    { name: 'limit', type: 'int', default: 100, help: 'Max URLs' },
  ],
  columns: ['url', 'last_crawled'],
  func: async (page, kwargs) => {
    const property = await resolveProperty(page, kwargs);
    const reason = String(kwargs.reason).toLowerCase();
    const limit = Number(kwargs.limit) || 100;

    const url = `https://search.google.com/search-console/index?resource_id=${encodeURIComponent(property)}`;
    await gotoAndWait(page, url, `document.querySelectorAll('table tr').length > 1`);

    const clicked = await evalInPage<{ ok: boolean; available: string[] }>(
      page,
      `const rows = [...document.querySelectorAll('table tr')].slice(1);
       const names = rows.map((r) => (r.cells[0] ? r.cells[0].innerText.trim() : ''));
       const idx = names.findIndex((n) => n.toLowerCase().includes(${JSON.stringify(reason)}));
       if (idx < 0) return { ok: false, available: names };
       const row = rows[idx];
       const target = row.cells[0];
       for (const el of [target, row]) {
         el.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
         el.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
         el.click();
       }
       return { ok: true, available: names };`
    );
    if (!clicked.ok) {
      throw new CommandExecutionError(
        `No reason matching "${kwargs.reason}". Available: ${clicked.available.filter(Boolean).join(' | ')}`
      );
    }

    // Wait for the drilldown URL and its URL table to render.
    const rows = await evalInPage<string[][] | null>(
      page,
      `const deadline = Date.now() + 20000;
       while (Date.now() < deadline) {
         if (location.pathname.includes('/index/drilldown')) {
           const t = [...document.querySelectorAll('table')].find(
             (x) => x.offsetParent && (x.rows[0]?.innerText || '').includes('URL')
           );
           if (t && t.rows.length > 1) {
             return [...t.rows].slice(1).map((r) => [...r.cells].map((c) => c.innerText.trim()));
           }
         }
         await __gscSleep(400);
       }
       return null;`
    );
    if (!rows) {
      throw new EmptyResultError(
        'Drilldown did not render a URL table — the reason may have zero affected URLs.'
      );
    }
    return rows.slice(0, limit).map((r) => ({ url: r[0], last_crawled: r[1] ?? '' }));
  },
});
